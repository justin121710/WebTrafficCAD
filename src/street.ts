import {validSection,type CrossSection} from "./passing";
import type {SpaceSettings} from './junctionSpace';
import {validRule,type WaitingRule} from './waiting';
import * as clipping from 'polygon-clipping';
import { getPathOffsetCurves } from './geometry';
import { getElementPrimitives } from './markings';
import { areaOf, boundaryError, bufferedSweeps } from './refuge';
import { bboxOf, bboxOverlap, dist, sub, dot, cross, unit } from './simulation/geom';

import type { CadElement, Point2D as Pt } from './types';

const pc = (clipping as typeof clipping & { default?: typeof clipping }).default ?? clipping;
const ring = (pts:Pt[]):clipping.Ring => pts.map(p=>[p.x,p.y]);
const open = (r:clipping.Ring) => r.slice(0,-1).map(([x,y])=>({x,y}));
export const streetTypes = [
  ['待確認','調查沿街出入口、行人及自行車目的地、各流向尖峰量與現況速度。'],
  ['ETW30 · 住宅出入','確認過境交通能否移出，優先檢視低速、穿越與沿街活動。'],
  ['GOW30 · 聯絡兼出入','核對沿街衝突、減速設施和自行車連續性，勿僅依速限推定可混流。'],
  ['GOW50 · 區域聯絡','檢查分隔設施、側街優先順序、轉向視距與穿越等候空間。'],
];
export interface StreetBrief { role:number; notes:string; section?:CrossSection; space?:SpaceSettings; waiting?:WaitingRule }
export function readStreetBrief(value?:StreetBrief):StreetBrief {
  return {...(validSection(value?.section)?{section:value.section}:{}),...(value?.space?{space:value.space}:{}),...(validRule(value?.waiting) ? {waiting:value.waiting} : {}),role:value && Number.isInteger(value.role) && streetTypes[value.role] ? value.role : 0,
    notes:typeof value?.notes==='string' ? value.notes.slice(0,2000) : ''};
}

// 合併直線取樣點，否則轉角內側的偏移交點可能折回前一個細分點。
export function frontagePoints(element:CadElement) {
  const line = getElementPrimitives(element).find(p=>p.kind==='line');
  const pts:Pt[]=[];
  for (const p of line?.pts ?? []) {
    if (pts.length && dist(pts.at(-1)!,p)<1e-7) continue;
    while (pts.length>=2) {
      const a=sub(pts.at(-1)!,pts.at(-2)!), b=sub(p,pts.at(-1)!);
      if (Math.abs(cross(a,b))>1e-9 || dot(a,b)<=0) break;
      pts.pop();
    }
    pts.push(p);
  }
  return pts;
}

// 必須與建築線共用一段邊；單點相觸或只碰到延伸帶的端面不算銜接。
function frontageLength(points:Pt[],line:Pt[]) {
  let length=0;
  for (let j=1;j<line.length;j++) {
    const origin=line[j-1], end=line[j], along=unit(sub(end,origin)), width=dist(origin,end);
    for (let i=0;i<points.length;i++) {
      const a=sub(points[i],origin), b=sub(points[(i+1)%points.length],origin);
      if (Math.max(Math.abs(cross(a,along)),Math.abs(cross(b,along)))>1e-6) continue;
      const d=dot(a,along), e=dot(b,along);
      length+=Math.max(0,Math.min(width,Math.max(d,e))-Math.max(0,Math.min(d,e)));
    }
  }
  return length;
}

export function reservedSurfaces(elements:CadElement[]) {
  return elements.flatMap((el):Pt[][]=>{
    if (el.type==='crosswalk') return [[el.pA1,el.pA2,el.pB2,el.pB1]];
    if (!['bicycle_lane','Sidewalk','island'].includes(el.type)) return [];
    return getElementPrimitives(el).flatMap(p=>p.kind==='poly' ? [p.pts] : []);
  });
}

export interface WalkInput {
  line:Pt[]; side:1|-1; depth:number; clearance:number; hulls:Pt[][]; reserved:Pt[][];
}
export interface WalkResult {
  band:Pt[]; kept:{points:Pt[];area:number;contact:number}[];
  swept:Pt[][][]; occupied:Pt[][][]; detached:number; holes:number; error?:string;
}
export function streetDifference({line,side,depth,clearance,hulls,reserved}:WalkInput):WalkResult {
  const out:WalkResult={band:[],kept:[],swept:[],occupied:[],detached:0,holes:0};
  const fail=(error:string)=>({...out,error,kept:[]});
  if (line.length<2 || line.some((p,i)=>!Number.isFinite(p.x+p.y) || i>0 && dist(p,line[i-1])<0.001))
    return fail('請選取至少有兩個相異節點的建築線。');
  if (![1,-1].includes(side) || !Number.isFinite(depth) || depth<0.1 || depth>50)
    return fail('延伸深度請輸入 0.1 至 50 m。');
  if (!Number.isFinite(clearance) || clearance<0 || clearance>20) return fail('掃掠外加淨距請輸入 0 至 20 m。');
  if (!hulls.length || hulls.some(h=>h.length<3 || h.some(p=>!Number.isFinite(p.x+p.y)))) return fail('請選取已完成的車輛掃掠。');
  const edge=getPathOffsetCurves(line,line,line,side*depth,1);
  // 以各線段法向偏移量定義深度。折角若自交，要求分段處理，避免跨越街廓。
  const band=[...line,...edge.reverse()];
  if (boundaryError(band)) return fail('延伸帶折返或自交，請減少深度、切換側向或分段繪製建築線。');
  out.band=band;
  const box=bboxOf(band);
  const nearby=hulls.filter(h=>bboxOverlap(box,bboxOf(h),clearance/Math.cos(Math.PI/12)+0.001));
  const mask=[ring([...band,band[0]])];
  try {
    const union=bufferedSweeps(nearby,clearance,line[0]);
    if (nearby.length && !union.length) return fail('掃掠聯集失敗，請縮小範圍後重試。');
    const traffic=union.map(p=>p.map(ring));
    const strips=reserved.filter(h=>h.length>=3 && bboxOverlap(box,bboxOf(h))).map(p=>[p.map((q):clipping.Pair=>[+q.x.toFixed(8),+q.y.toFixed(8)])]);
    const swept=traffic.length ? pc.intersection(mask,traffic) : [];
    out.swept=swept.map(p=>p.map(open));
    // 保留帶與車輛掃掠可能重疊，先扣車流，再只記錄餘下被設施占用的部分。
    const free=swept.length ? pc.difference(mask,traffic) : [mask];
    const fixed=strips.length ? pc.union(strips[0],...strips.slice(1)) : [];
    out.occupied=fixed.length ? pc.intersection(free,fixed).map(p=>p.map(open)) : [];
    const left=fixed.length ? pc.difference(free,fixed) : free;
    for (const poly of left) {
      if (poly.length!==1) {out.holes++;continue;}
      const points=open(poly[0]), contact=frontageLength(points,line),area=areaOf(points);
      if (contact<0.001 || area<0.01) { out.detached++;continue; }
      out.kept.push({points,area,contact});
    }
    out.kept.sort((a,b)=>b.area-a.area);
    if (!out.kept.length) return fail('沒有與建築線連接且可建立的完整人行道。請檢查延伸方向與路徑。');
    return out;
  } catch {
    return fail('無法完成幾何差集，請檢查圖形並縮小延伸範圍。');
  }
}
