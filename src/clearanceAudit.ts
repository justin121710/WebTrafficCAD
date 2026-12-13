import type {CadElement, Point2D as Pt} from './types';
import type {SimDoc} from './simulation/model';
import type {ResultEntry} from './simulation/store';
import {checkClearance, CLEARANCE_RANGE, type Hull, type Obstacle} from './simulation/analysis';
import {buildObstacles} from './simulation/obstacles';
import {bboxOverlap, bboxOf, dist} from './simulation/geom';
import {areaOf, boundaryError, findRefuges} from './refuge';
import {refugeDesign, replaceRefuge} from './refugeDesign';

export interface AuditPath {
  key:string;
  pathId:string;
  vehicleId:string;
  name:string;
  vehicle:string;
  guide:Pt[];
  hulls:Hull[];
}
export interface AuditInput {
  elements:CadElement[];
  paths:AuditPath[];
  unavailable:string[];
  floor:number;
  islandIsHard:boolean;
}
export type AuditIssue='intrusion'|'clearance'|'invalid'|'clear';
export interface AuditHit {
  key:string;
  at:Pt;
  severity:'intrusion'|'clearance';
  firstStation:number|null;
  distance:number;
}
export interface AuditRow {
  id:string;
  label:string;
  index:number;
  kind:AuditIssue;
  center:Pt;
  points:Pt[];
  closed:boolean;
  area:number|null;
  required:number;
  minimum:number|null;
  hits:AuditHit[];
  reason?:string;
  proposal?:{element:CadElement; points:Pt[]; area:number; minimum:number|null};
}
export interface AuditReport {
  rows:AuditRow[];
  gap:number;
  unavailable:string[];
  used:number;
}
export const issueLabels:Record<AuditIssue,string>={intrusion:'侵入或接觸',clearance:'淨距不足',invalid:'無法檢核',clear:'未見衝突'};

export function auditInput(elements:CadElement[], doc:SimDoc, entries:ResultEntry[]):AuditInput {
  const paths:AuditPath[]=[], unavailable:string[]=[];
  const results=new Map(entries.map(e=>[e.key,e]));
  for (const p of doc.paths) {
    if (!p.visible) { unavailable.push(p.name+'（已隱藏）'); continue; }
    if (!p.vehicleIds.length) unavailable.push(p.name+'（未指定車種）');
    for (const vehicleId of p.vehicleIds) {
      const key=p.id+'|'+vehicleId, e=results.get(key);
      if (!e || e.partial || e.pathId!==p.id || e.vehicleId!==vehicleId || e.result.status!=='ok' ||
          e.result.metrics.jackknife || !e.result.hulls.length || e.result.hulls.some(h=>
            h.pts.length<3 || h.pts.some(q=>!Number.isFinite(q.x) || !Number.isFinite(q.y)))) {
        unavailable.push(p.name+' · '+(e?.result.vehicle.name ?? vehicleId)+'（缺少可行的完整掃掠）');
        continue;
      }
      paths.push({key,pathId:p.id,vehicleId,name:p.name,vehicle:e.result.vehicle.name,guide:e.result.built.pts,hulls:e.result.hulls});
    }
  }
  return {elements,paths,unavailable,floor:doc.settings.bufferM,islandIsHard:doc.settings.islandIsHard};
}

export function isLanding(el:CadElement) {
  // RC2 的範本只有自動識別碼；手繪人行道、建築線與分隔帶一律不可批次裁切。
  return el.type==='Sidewalk' && !el.separator && !el.walkSource &&
    (el.landing===true || (el.landing==null && /^landing-[a-z0-9]+-[a-z0-9]+$/i.test(el.id)));
}

const hard=(el:CadElement,markings:boolean)=>el.type==='BuildingLine' || el.type==='Sidewalk' ||
  (el.type==='island' && (!!el.refuge || markings && el.hatchPattern!=='cross'));
function label(el:CadElement) {
  if (el.type==='island') {
    if (!el.refuge) return '實體槽化島';
    return el.refuge.templateRole==='corner' ? '轉角保護島' : el.refuge.templateRole==='median' ? '中央庇護島' : '行人庇護島';
  }
  if (el.type==='Sidewalk') return el.separator ? '實體分隔帶' : isLanding(el) ? '行人等候區' : '人行道';
  return '建築線';
}
function originalGap(el:CadElement) {
  if (el.type==='island') return el.refuge?.clearance ?? 0;
  if (el.type==='Sidewalk') return el.walkSource?.clearance ?? el.landingCut?.clearance ?? 0;
  return 0;
}
function normalize(points:Pt[],closed:boolean) {
  const pts=points.filter((p,i)=>!i || dist(points[i-1],p)>1e-9);
  if (closed && pts.length>1 && dist(pts[0],pts.at(-1)!)<1e-9) pts.pop();
  return pts;
}
function distances(obstacle:Obstacle, paths:AuditPath[], gap:number) {
  let minimum:number|null=null;
  const hits:AuditHit[]=[];
  for (const p of paths) {
    const {conflicts,minClearance}=checkClearance(p.hulls,[obstacle],gap);
    if (minClearance!==null) minimum=Math.min(minimum ?? Infinity,minClearance);
    for (const c of conflicts) {
      if (c.severity==='crossing') continue;
      hits.push({key:p.key,severity:c.severity,at:c.at,distance:c.minDist,
        firstStation:p.hulls.find(h=>h.pose===c.pose)?.s ?? null});
    }
  }
  hits.sort((a,b)=>a.distance-b.distance);
  return {hits,minimum};
}

function propose(el:CadElement, row:AuditRow, input:AuditInput, ob:Obstacle) {
  if (!isLanding(el) && !(el.type==='island' && el.refuge)) {
    row.reason=el.type==='BuildingLine' ? '建築線為現況限制，請調整車流或核對量測。' :
      '請在原圖調整配置、分隔帶或建築線推算範圍。';
    return;
  }
  const design=el.type==='island' ? el.refuge : el.type==='Sidewalk' ? el.landingCut : null;
  const keys=new Set(input.paths.map(p=>p.key));
  if (design?.sources.length && design.sources.some((_,i)=>!design.sourceKeys || !keys.has(design.sourceKeys[i]))) {
    row.reason='缺少前次裁切採用的路徑或車種，請先核對來源。';
    return;
  }
  if (input.unavailable.length) {row.reason='有未納入的路徑，請先恢復顯示或修正模擬。';return;}
  const radius=row.required/Math.cos(Math.PI/12)+0.001;
  const hulls=input.paths.flatMap(p=>p.hulls.filter(h=>bboxOverlap(ob.bbox,h.bbox,radius)).map(h=>h.pts));
  const result=findRefuges({boundary:row.points,hulls,clearance:row.required});
  if (result.error || result.holes || result.candidates.length!==1) {
    row.reason=result.error || (result.holes ? '裁切後帶孔，請手動設計。' :
      result.candidates.length ? '裁切後分成多塊，請逐一設計。' : '掃掠覆蓋整個範圍，請調整配置。');
    return;
  }
  const {points,area}=result.candidates[0];
  if (!row.area || area>=row.area || boundaryError(points)) {
    row.reason='無法取得單一有效的內縮輪廓。';
    return;
  }
  let element:CadElement;
  if (el.type==='island' && el.refuge) {
    const sources=input.paths.map(p=>({key:p.key,path:{name:p.name},result:{vehicle:{name:p.vehicle}}}));
    const next=refugeDesign(el.refuge.boundary ?? row.points,row.required,0,sources,sources,el.refuge);
    element=replaceRefuge(el,{points,refuge:next});
  } else if (el.type==='Sidewalk') {
    element={...el,points,cpLeft:undefined,cpRight:undefined,landing:true,landingCut:{
      previous:row.points,clearance:row.required,sourceKeys:input.paths.map(p=>p.key),
      sources:input.paths.map(p=>p.name+' · '+p.vehicle),
    }};
  } else return;
  const updated=buildObstacles([element],{islandIsHard:true})[0];
  if (!updated?.polygon) {row.reason='新輪廓無法檢核。';return;}
  const after=distances(updated,input.paths,row.required);
  if (after.hits.length) {row.reason='裁切後複核仍有衝突，請手動設計。';return;}
  row.proposal={element,points,area,minimum:after.minimum};
}

/** 一列對應一個實體，裁切前後均對本次全部車種和路徑複核。 */
export function runAudit(input:AuditInput, gap=input.floor):AuditReport {
  if (!input.paths.length) throw new Error('請先完成至少一組可行的車輛軌跡。');
  if (!Number.isFinite(gap) || gap<input.floor || gap<0 || gap>20)
    throw new Error('淨距不可小於模擬設定或超過 20 m。');
  const rows:AuditRow[]=[];
  for (const el of input.elements) {
    if (!hard(el,input.islandIsHard)) continue;
    const ob=buildObstacles([el],{islandIsHard:input.islandIsHard})[0];
    const closed=el.type!=='BuildingLine', required=Math.max(originalGap(el),gap);
    const raw=ob?.polygon ?? (ob?.segs.length ? [ob.segs[0][0],...ob.segs.map(s=>s[1])] : []);
    const points=normalize(raw,closed);
    const b=bboxOf(points);
    const row:AuditRow={id:el.id,index:rows.length+1,label:label(el),kind:'invalid',points,closed,required,
      center:points.length ? {x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2} : {x:0,y:0},
      minimum:null,area:closed && points.length>=3 ? areaOf(points) : null,hits:[]};
    rows.push(row);
    if (!ob || points.length<(closed?3:2) || points.some(p=>!Number.isFinite(p.x+p.y)) ||
        (closed && boundaryError(points))) {
      row.reason='輪廓不完整、自交或有過短邊，請檢查節點。';
      continue;
    }
    const {hits,minimum}=distances(ob,input.paths,required);
    row.minimum=minimum;
    row.hits=hits;
    row.kind=hits[0]?.severity ?? 'clear';
    if (hits.length) propose(el,row,input,ob);
  }
  const rank:Record<AuditIssue,number>={intrusion:0,clearance:1,invalid:2,clear:3};
  rows.sort((a,b)=>rank[a.kind]-rank[b.kind] || a.index-b.index);
  return {rows,gap,unavailable:input.unavailable,used:input.paths.length};
}

export function auditReplacements(report:AuditReport, ids:string[]) {
  if (report.unavailable.length) return [];
  const selected=new Set(ids);
  return report.rows.flatMap(r=>r.proposal && selected.has(r.id) ? [r.proposal.element] : []);
}

export function distanceText(n:number|null,gap:number) {
  return n===null ? '大於 '+Math.max(gap,CLEARANCE_RANGE)+' m' :
    n<=0 ? '侵入或接觸' : n.toFixed(3)+' m';
}

const quote=(s:string)=>'"'+(/^[\s]*[-=+@]/.test(s) ? "'" : '')+s.replaceAll('"','""')+'"';
const num=(value:number|null)=>value==null ? '' : value.toFixed(3);
export function auditCsv(input:AuditInput, report:AuditReport, name:string) {
  const lines=[['專案',quote(name)],['已納入組數',report.used],['未納入',quote(report.unavailable.join('、') || '無')],
    ['計算範圍','全圖實體含隱藏圖層。建議輪廓尚未套用，請另核對視距、等候及無障礙空間。'],
    ['納入路徑與車種',quote(input.paths.map(p=>p.name+' · '+p.vehicle).join('、'))],
    ['編號','對象','圖元識別碼','狀態','要求淨距 (m)','現況最小淨距','面積 (m²)','衝突路徑','車種','首處里程 (m)','衝突點 X (m)','衝突點 Y (m)',
      '建議面積 (m²)','減少面積 (m²)','建議最小淨距','備註']];
  const byKey=new Map(input.paths.map(p=>[p.key,p]));
  for (const r of report.rows) {
    for (const hit of r.hits.length ? r.hits : [null]) {
      const path=hit ? byKey.get(hit.key) : null;
      lines.push([r.index,r.label,quote(r.id),issueLabels[hit?.severity ?? r.kind],num(r.required),
        r.kind==='invalid' ? '' : distanceText(r.minimum,r.required),num(r.area),
        quote(path?.name ?? ''),quote(path?.vehicle ?? ''),num(hit?.firstStation ?? null),
        num(hit?.at.x ?? null),num(hit?.at.y ?? null),num(r.proposal?.area ?? null),
        r.proposal ? num(r.area!-r.proposal.area) : '',r.proposal ? distanceText(r.proposal.minimum,r.required) : '',quote(r.reason ?? '')]);
    }
  }
  return '\ufeff'+lines.map(row=>row.join(',')).join('\r\n')+'\r\n';
}
