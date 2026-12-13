import {grid} from './clipGrid';
import Clip from 'clipper-lib';
import type {CadElement,Point2D as Pt,IslandElement} from './types';
import type {AuditInput} from './clearanceAudit';
import {areaOf,boundaryError} from './refuge';
import {reservedSurfaces} from './street';
import {bboxOf,bboxOverlap,distanceToPolygonEdges,dist} from './simulation/geom';
import {checkClearance,expandConvex} from './simulation/analysis';
import {buildObstacles} from './simulation/obstacles';
import {measureRoom,type Room} from './waiting';
import {rollInside} from './islandCurve';

export const treatments=['待檢討','保留通行','銜接人行道','評估槽化標線','保留視距'] as const;
export type Decisions=Record<string,number>;
export interface SpaceSettings {boundary:Pt[]; gap:number; radius:number; built:string[]; diameter?:number; choices?:Decisions}
export interface SpaceInput {data:AuditInput; settings:SpaceSettings}
export type Region=Pt[][]; // 外環與內孔
export interface Lot {
  key:string;
  index:number; region:Region; area:number; touches:boolean; center:Pt;
  outline?:Pt[]; usable:number; room?:Room; radius?:number; reason?:string; placed?:string;
}
export interface SpaceResult {
  swept:Region[]; unswept:Region[]; buffer:Region[]; reserved:Region[]; existing:Region[]; lots:Lot[];
  total:number; raw:number; free:number; stale:string[]; difference:number;
}
export const regionArea=(region:Region)=>areaOf(region[0])-region.slice(1).reduce((s,h)=>s+areaOf(h),0);
export const regionSum=(regions:Region[])=>regions.reduce((s,p)=>s+regionArea(p),0);
export const canPlace=(lot:Lot)=>!!lot.outline && !lot.reason && !lot.placed;
export function sameOutline(a:Pt[],b:Pt[]) {
  if (a.length!==b.length) return false;
  const first=b.findIndex(p=>dist(a[0],p)<1e-6);
  return first>=0 && a.every((p,i)=>dist(p,b[(first+i)%b.length])<=1e-6);
}

export function asIsland(lot:Lot,data:AuditInput,settings:SpaceSettings,id:string):IslandElement {
  return {type:'island',id,points:lot.outline!,designVehicle:'passenger',laneWidth:0,hasHatching:false,
    refuge:{clearance:settings.gap,radius:settings.radius,rollingRadius:lot.radius,curve:'rolling-v1',
      fromJunction:true,sources:data.paths.map(p=>p.name+' · '+p.vehicle),sourceKeys:data.paths.map(p=>p.key)}};
}
export function addLots(input:SpaceInput,result:SpaceResult,indices:number[],id:()=>string) {
  if (result.stale.length || input.data.unavailable.length || !input.data.paths.length) return [];
  return result.lots.filter(l=>canPlace(l) && indices.includes(l.index)).map(l=>asIsland(l,input.data,input.settings,id()));
}

// 只在同一份不可變的模擬與圖面快照內重用布林分區。改動邊界或淨距必須重建。
function partitioner(data:AuditInput) {
  let key='',cache:ReturnType<typeof partition>|undefined;
  function partition(boundary:Pt[],gap:number) {
    const g=grid(boundary[0]),box=bboxOf(boundary);
    if (Math.max(box.maxX-box.minX,box.maxY-box.minY)>10000) throw new Error('圈選範圍超過 10 km，請按路口分別計算。');
    const hulls=data.paths.flatMap(p=>p.hulls.filter(h=>bboxOverlap(box,h.bbox,gap/Math.cos(Math.PI/12)+0.001)));
    const rawShapes=hulls.map(h=>h.pts);
    const mask=g.op(g.solids([boundary]),[],Clip.ClipType.ctUnion);
    const traffic=g.partition(mask,rawShapes);
    if (!traffic.occupied.length) throw new Error('路口範圍內沒有車身掃掠，請重新圈選。');
    const withGap=g.partition(traffic.left,gap?rawShapes.map(h=>expandConvex(h,gap)):[]);
    const nearby=(els:CadElement[])=>reservedSurfaces(els).filter(ps=>ps.length>=3&&bboxOverlap(box,bboxOf(ps)));
    const reserved=g.partition(withGap.left,nearby(data.elements.filter(e=>e.type!=='island')));
    return {g,hulls,traffic,withGap,reserved,nearby};
  }
  return (boundary:Pt[],gap:number)=>{
    const next=JSON.stringify([boundary,gap]);
    if (cache && key===next) return cache;
    cache=partition(boundary,gap);
    key=next;
    return cache;
  };
}

/** 先對整個路口扣除所有車流，再分配用途。計算不需要任何預先設定的島體。 */
export function junctionSpace({data,settings}:SpaceInput) {
  return createJunctionSolver(data)(settings);
}

export function createJunctionSolver(data:AuditInput) {
  const prepare=partitioner(data);
  return (settings:SpaceSettings)=>solveSpace(data,settings,prepare);
}

function solveSpace(data:AuditInput,settings:SpaceSettings,prepare:ReturnType<typeof partitioner>):SpaceResult {
  const {boundary,gap,radius,built}=settings;
  const error=boundaryError(boundary);
  if (error) throw new Error(error);
  if (!data.paths.length) throw new Error('請先建立可用的車輛軌跡。');
  if (!Number.isFinite(radius) || radius<0.01 || radius>20 || !Number.isFinite(gap) || gap<data.floor || gap<0 || gap>20)
    throw new Error('請檢查淨距及修圓半徑。');
  const {g,hulls,traffic,withGap,reserved,nearby}=prepare(boundary,gap);
  const prior=data.elements.filter((e):e is IslandElement=>e.type==='island' && !!e.refuge?.fromJunction && built.includes(e.id));
  const other=data.elements.filter(e=>e.type==='island'&&!prior.some(item=>item.id===e.id));
  const fixed=g.partition(reserved.left,nearby(other));
  const lots:Lot[]=[];
  for (const region of fixed.left) {
    const form=region[0], area=regionArea(region);
    const b=bboxOf(form);
    const touches=form.some(p=>distanceToPolygonEdges(p,boundary)<0.00001);
    // 記錄與分區座標綁定，不依序號。路徑改變造成分區移動時不繼承舊處理方式。
    const key=JSON.stringify(region.map(ps=>ps.map(p=>[Math.round(p.x*1e6),Math.round(p.y*1e6)])));
    const lot:Lot={key,index:0,region,area,usable:0,touches,center:{x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2}};
    lots.push(lot);
    if (region.length>1) {lot.reason='含內孔，需分段設計';continue;}
    if (area<0.01) {lot.reason='細部餘隙';continue;}
    const rolled=rollInside(form,radius);
    if (!rolled) {lot.reason='過窄或分裂，請另行檢討';continue;}
    const parts=g.op(g.solids([form]),g.solids([rolled.points]),Clip.ClipType.ctIntersection);
    const raw=parts[0]?.[0];
    // 輪廓交點有時會產生小於 1 mm 的短弦。僅移除冗餘端點，並重驗沒有越界。
    const outline:Pt[]=[];
    for (const p of raw??[]) if (!outline.length||dist(p,outline.at(-1)!)>=0.001) outline.push(p);
    if (outline.length>1 && dist(outline[0],outline.at(-1)!)<0.001) outline.pop();
    if (parts.length!==1 || parts[0].length!==1 || boundaryError(outline) ||
        (raw.length!==outline.length && g.op(g.solids([outline]),g.solids([form]),Clip.ClipType.ctDifference).length)) {
      lot.reason='需分段或修整邊界';continue;
    }
    lot.outline=outline;
    lot.usable=areaOf(outline);
    lot.radius=rolled.radius;
    const island=asIsland(lot,data,settings,'trial');
    const obstacles=buildObstacles([island],{islandIsHard:true});
    if(!obstacles[0]?.polygon || checkClearance(hulls,obstacles,gap).conflicts.length) {
      lot.reason='修圓後仍有衝突';delete lot.outline;lot.usable=0;continue;
    }
    lot.room=measureRoom(outline);
    lot.center=lot.room.center;
    const placed=prior.find(e=>!e.cpLeft&&!e.cpRight&&sameOutline(e.points,outline) &&
      e.refuge?.clearance===gap && e.refuge.radius===radius &&
      e.refuge.sourceKeys?.length===data.paths.length && data.paths.every((p,i)=>e.refuge!.sourceKeys![i]===p.key));
    if (placed) lot.placed=placed.id;
  }
  lots.sort((a,b)=>Number(a.touches)-Number(b.touches) || Math.round(b.area*1000)-Math.round(a.area*1000) ||
    Math.round(b.center.y*1000)-Math.round(a.center.y*1000) || a.center.x-b.center.x);
  lots.forEach((l,i)=>l.index=i+1);
  const stale=prior.filter(e=>!lots.some(l=>l.placed===e.id)).map(e=>e.id);
  const total=areaOf(boundary),raw=regionSum(traffic.left),free=regionSum(fixed.left);
  const difference=total-regionSum(traffic.occupied)-regionSum(withGap.occupied)-regionSum(reserved.occupied)-regionSum(fixed.occupied)-free;
  if (Math.abs(difference)>Math.max(0.001,total*1e-7)) throw new Error('分區面積未閉合，請檢查路口邊界及圖元。');
  return {total,raw,free,difference,lots,stale,swept:traffic.occupied,unswept:traffic.left,buffer:withGap.occupied,reserved:reserved.occupied,existing:fixed.occupied};
}

export function account(result:SpaceResult,picks:number[],choices:Decisions) {
  let islands=0,review=0,gap=0,unassigned=0;
  for (const lot of result.lots) {
    if (lot.placed || picks.includes(lot.index) && canPlace(lot)) {
      islands+=lot.usable;
      gap+=lot.area-lot.usable;
    } else if (choices[lot.key]) review+=lot.area;
    else unassigned+=lot.area;
  }
  return {islands,review,gap,unassigned};
}
export function spaceCsv(input:SpaceInput,result:SpaceResult,picks:number[],choices:Decisions) {
  const {settings,data}=input;
  const a=account(result,picks,choices);
  const f=(n:number)=>n.toFixed(6);
  const q=(s:string)=>'"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
  const rows:(string|number)[][]=[
    ['全路口差集','面積單位 m²，長度單位 m。勾選為試算，處理意向不會自行改圖。'],
    ['納入車流',q(data.paths.map(p=>p.name+' · '+p.vehicle).join('、'))],['未納入',q(data.unavailable.join('、')||'無')],
    ['原島形未能重現',q(result.stale.join('、')||'無')],
    ['外加淨距',settings.gap],['滾圓上限',settings.radius],['快選試放直徑',settings.diameter??2.4],['路口面積',f(result.total)],
    ['掃掠聯集',f(regionSum(result.swept))],['未掃掠面積',f(result.raw)],
    ['淨距帶',f(regionSum(result.buffer))],['既有鋪面與行穿線',f(regionSum(result.reserved))],['保留既有島與槽化區',f(regionSum(result.existing))],
    ['剩餘面積',f(result.free)],['已建與勾選島體',f(a.islands)],['修圓餘隙',f(a.gap)],['已註記',f(a.review)],['未分配',f(a.unassigned)],
    ['總面積閉合差',f(result.difference)],
    ['區號','位置','剩餘面積','試放直徑','可建島面積','實際滾圓半徑','處理','限制','中心 X','中心 Y'],
  ];
  for (const l of result.lots) rows.push([l.index,l.touches?'接邊':'內部',f(l.area),l.room?.diameter??'',f(l.usable),l.radius??'',
    l.placed?'已建重現':picks.includes(l.index)?'勾選試算':treatments[choices[l.key]??0],l.reason??'',f(l.center.x),f(l.center.y)]);
  rows.push(['區號','環別','點號','X (m)','Y (m)']);
  const trace=(id:number,label:string,points:Pt[])=>points.forEach((p,i)=>rows.push([id,label,i+1,f(p.x),f(p.y)]));
  trace(0,'路口邊界',settings.boundary);
  for (const [name,regions] of [['掃掠聯集',result.swept],['未掃掠區',result.unswept],['淨距帶',result.buffer],
      ['保留鋪面',result.reserved],['既有島與槽化區',result.existing]] as const)
    regions.forEach((r,i)=>r.forEach((ps,j)=>trace(0,name+' '+(i+1)+(j?' 內孔 '+j:' 外環'),ps)));
  for (const l of result.lots) {
    l.region.forEach((p,i)=>trace(l.index,i?'孔洞 '+i:'原差集',p));
    if (l.outline) trace(l.index,'修圓',l.outline);
  }
  return '\ufeff'+rows.map(r=>r.join(',')).join('\r\n')+'\r\n';
}

// 重算配對必須比較實心面積，外環包含的孔洞不計。與全路口差集共用整數座標系。
export function overlapArea(a:Pt[],region:Region) {
  if (!a.length || !region[0]?.length || !bboxOverlap(bboxOf(a),bboxOf(region[0]))) return 0;
  const g=grid(a[0]);
  return regionSum(g.op(g.solids([a]),region.map(g.path),Clip.ClipType.ctIntersection));
}

// For a freshly generated plan only. Never cut a user's existing CAD drawing.
// Keep every connected pad and separator intact or reject the layout for review.
export function fitNewPavements(data:AuditInput) {
  if (!data.paths.length || data.unavailable.length) throw new Error('缺少完整可行的車流，請調整配置。');
  const g=grid({x:0,y:0});
  const gap=data.floor+0.005;
  const boxes=data.elements.flatMap(e=>e.type==='Sidewalk'?[bboxOf(e.points!)]:[]);
  const mask=data.paths.flatMap(p=>p.hulls.filter(h=>boxes.some(b=>bboxOverlap(h.bbox,b,gap*1.04)))
    .map(h=>expandConvex(h.pts,gap)));
  if (!mask.length) return data.elements;
  const clip=g.union(mask).flatMap(p=>p.map(g.path));
  const items=data.elements.map(e=>e.type==='crosswalk'?{...e}:e);
  const crossings=items.filter(e=>e.type==='crosswalk');
  return items.map(e=>{
    if (e.type!=='Sidewalk') return e;
    const original=e.points!;
    // A curved cut through a landing would leave the old zebra ending in
    // traffic. Use the deepest incursion on each side as a straight kerb
    // and extend both corners of that crossing to the new kerb.
    let parts=g.op(g.solids([original]),clip,Clip.ClipType.ctDifference);
    if (e.landing) {
      const hits=g.op(g.solids([original]),clip,Clip.ClipType.ctIntersection);
      for (const z of crossings) for (const [a,b,opposite] of [['pA1','pB1','pA2'],['pA2','pB2','pA1']] as const) {
        const p=z[a],q=z[b],r=z[opposite];
        if (distanceToPolygonEdges(p,original)>1e-6||distanceToPolygonEdges(q,original)>1e-6) continue;
        const x=Math.sign(p.x-r.x),y=Math.sign(p.y-r.y);
        const projection=(v:Pt)=>(v.x-p.x)*x+(v.y-p.y)*y;
        let depth=0;
        for(const [hit] of hits) if (hit.some(v=>projection(v)<0.00001))
          for(const v of hit) depth=Math.max(depth,projection(v));
        if (depth<0.00001) continue;
        depth=Math.ceil(depth*1000)/1000;
        const extend=(v:Pt)=>({x:v.x+x*depth,y:v.y+y*depth});
        z[a]=extend(p);z[b]=extend(q);
        const at=(along:number,across:number)=>({x:z[a].x+x*along-y*across,y:z[a].y+y*along+x*across});
        const halfPlane=g.solids([[at(0,-100),at(0,100),at(100,100),at(100,-100)]]);
        parts=g.op(parts.flatMap(r=>r.map(g.path)),halfPlane,Clip.ClipType.ctIntersection);
      }
    }
    if (parts.length===1 && parts[0].length===1) {
      const ring=parts[0][0];
      parts[0][0]=ring.filter((p,i)=>dist(p,ring[(i+1)%ring.length])>=0.001);
    }
    if (parts.length!==1 || parts[0].length!==1 || boundaryError(parts[0][0]))
      throw new Error('車身掃掠切斷等候區或分隔帶，請增加車道寬或退縮。');
    const points=parts[0][0];
    if (Math.abs(areaOf(points)-areaOf(original))<0.0001) return e;
    return {...e,points,...e.landing&&!e.medianLanding?{landingCut:{previous:original,clearance:data.floor,
      sourceKeys:data.paths.map(p=>p.key),sources:data.paths.map(p=>p.name+' · '+p.vehicle)}}:{}};
  });
}
