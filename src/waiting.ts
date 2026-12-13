import type {Point2D as Pt} from './types';
import {bboxOf,dist,pointInPolygon,distanceToPolygonEdges} from './simulation/geom';

/** 專案自訂的平面試放條件，單位為公尺。ring 為圓周到邊界的單側留設。 */
export interface WaitingRule {diameter:number; ring:number; keepCrossing?:boolean}
export interface Room {center:Pt; diameter:number; upper:number}
export type Fit='fits'|'short'|'uncertain'|'measure';
export const fitLabels:Record<Fit,string>={fits:'可放入',short:'空間不足',uncertain:'需複核',measure:'僅量測'};
export function validRule(value:unknown):value is WaitingRule {
  const rule=value as WaitingRule;
  return !!rule && (rule.keepCrossing===undefined || typeof rule.keepCrossing==='boolean') && Number.isFinite(rule.diameter) && rule.diameter>=0.1 && rule.diameter<=20 &&
    Number.isFinite(rule.ring) && rule.ring>=0 && rule.ring<=5 &&
    [rule.diameter,rule.ring].every(n=>Math.abs(n*1000-Math.round(n*1000))<1e-8);
}
export const targetDiameter=(rule:WaitingRule)=>Math.round((rule.diameter+2*rule.ring)*1000)/1000;

export function fit(room:Room,rule?:WaitingRule):Fit {
  if (!rule) return 'measure';
  const required=targetDiameter(rule);
  if (room.diameter>=required) return 'fits';
  return room.upper<required ? 'short' : 'uncertain';
}

interface Cell extends Pt { dx:number; dy:number; bound:number }

/**
 * 在單一無孔的簡單多邊形找可容納的圓。先沿最長邊轉到局部座標。
 * 到邊界的帶號距離為 1-Lipschitz，格心值加半對角線即格內半徑上界。
 * 優先細分上界最高的格子，保留未探索格子的上界，達到預算仍可保守判定。
 */
export function measureRoom(points:Pt[],budget=Math.max(256,Math.min(30000,Math.floor(2000000/points.length)))):Room {
  let length=0,u=1,v=0;
  for (let i=0;i<points.length;i++) {
    const a=points[i],b=points[(i+1)%points.length],l=dist(a,b);
    if (l>length) {u=(b.x-a.x)/l;v=(b.y-a.y)/l;length=l;}
  }
  const origin=points[0];
  const local=points.map(p=>({x:(p.x-origin.x)*u+(p.y-origin.y)*v,y:(p.y-origin.y)*u-(p.x-origin.x)*v}));
  const {minX,minY,maxX,maxY}=bboxOf(local);
  const dx=(maxX-minX)/2,dy=(maxY-minY)/2,limit=Math.min(dx,dy);
  const cells:Cell[]=[];
  let best=0,chosen=local[0];
  function visit(x:number,y:number,hx:number,hy:number) {
    const p={x,y};
    const score=(pointInPolygon(p,local)?1:-1)*distanceToPolygonEdges(p,local);
    if (score>best) {best=score;chosen=p;}
    const bound=Math.min(limit,score+Math.hypot(hx,hy));
    if (bound<=best) return;
    let k=cells.length;
    while (k>0) {
      const parent=(k-1)>>1;
      if (cells[parent].bound>=bound) break;
      cells[k]=cells[parent];k=parent;
    }
    cells[k]={x,y,dx:hx,dy:hy,bound};
  }
  visit(minX+dx,minY+dy,dx,dy);
  while (cells.length && cells[0].bound-best>0.000125 && budget-->0) {
    const top=cells[0],last=cells.pop()!;
    if (cells.length) {
      let k=0;
      while (2*k+1<cells.length) {
        let child=2*k+1;
        if (child+1<cells.length && cells[child+1].bound>cells[child].bound) child++;
        if (last.bound>=cells[child].bound) break;
        cells[k]=cells[child];k=child;
      }
      cells[k]=last;
    }
    const {x,y,dx,dy}=top;
    if (dx>=dy) {visit(x-dx/2,y,dx/2,dy);visit(x+dx/2,y,dx/2,dy);}
    else {visit(x,y-dy/2,dx,dy/2);visit(x,y+dy/2,dx,dy/2);}
  }
  const center={x:origin.x+chosen.x*u-chosen.y*v,y:origin.y+chosen.x*v+chosen.y*u};
  // 回到圖面座標重新量測，顯示值只向下取至毫米。上界不向下取整。
  const verified=pointInPolygon(center,points)?2*distanceToPolygonEdges(center,points):0;
  const diameter=Math.floor(verified*1000)/1000;
  const upper=Math.max(verified,2*best,2*(cells[0]?.bound??0))+1e-9;
  return {center,diameter,upper};
}

/** 以實際共邊量測斑馬線端部，僅相碰一點、偏移或分成兩段不可當作連續全寬。 */
export interface Contact {length:number; span:[Pt,Pt]|null}
export interface CrossingEdge {id:string; start:Pt; end:Pt; width:number; now:Contact; after?:Contact}
export interface LandingEdges {expected:number; edges:CrossingEdge[]}
const eps=1e-6;

export function contact(points:Pt[],a:Pt,b:Pt):Contact {
  const width=dist(a,b);
  if (width<eps) return {length:0,span:null};
  const ux=(b.x-a.x)/width,uy=(b.y-a.y)/width;
  const along=(p:Pt)=>(p.x-a.x)*ux+(p.y-a.y)*uy;
  const side=(p:Pt)=>Math.abs((p.x-a.x)*uy-(p.y-a.y)*ux);
  const on=(t:number)=>({x:a.x+ux*t,y:a.y+uy*t});
  const intervals:[number,number][]=[];
  for (let i=0;i<points.length;i++) {
    const p=points[i],q=points[(i+1)%points.length];
    if (side(p)>eps || side(q)>eps) continue;
    const x=along(p),y=along(q);
    const l=Math.max(0,Math.min(x,y)),r=Math.min(width,Math.max(x,y));
    if (r-l>eps) intervals.push([l,r]);
  }
  let l=0,r=0,best:Contact={length:0,span:null};
  for (const [from,to] of intervals.sort((u,v)=>u[0]-v[0])) {
    if (from>r+eps) l=from;
    r=Math.max(r,to);
    if (r-l>best.length) best={length:r-l,span:[on(l),on(r)]};
  }
  return best;
}

export function crossingEdges(lines:Pick<CrossingEdge,'id'|'start'|'end'>[],expected:number,
  points:Pt[],after?:Pt[],previous?:Pt[]):LandingEdges {
  const edges:CrossingEdge[]=[];
  for (const {id,start,end} of lines) {
    const now=contact(points,start,end);
    if (!now.length && !(previous && contact(previous,start,end).length)) continue;
    edges.push({id,start,end,width:dist(start,end),now,after:after && contact(after,start,end)});
  }
  return {expected,edges};
}
export function incomplete(link?:LandingEdges,current=false) {
  if (!link) return false;
  return new Set(link.edges.map(e=>e.id)).size<link.expected ||
    link.edges.some(e=>(current?e.now:e.after??e.now).length+eps<e.width);
}
export function linkText(link?:LandingEdges,current=false) {
  if (!link) return '';
  const missing=new Set(link.edges.map(e=>e.id)).size<link.expected;
  const numbers=link.edges.map(e=>(current?e.now:e.after??e.now).length.toFixed(3)+' / '+e.width.toFixed(3)+' m');
  if (missing) numbers.push('未辨識完整端點');
  return numbers.join('、');
}
