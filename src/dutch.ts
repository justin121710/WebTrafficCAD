import { capsule,DEFAULT_ISLAND_RADIUS } from './islandCurve';
import { getPathOffsetCurves } from './geometry';
import { areaOf, boundaryError } from './refuge';
import { newId } from './simulation/model';
import type { BicycleLaneElement, CadElement, LineElement, Point2D as Pt } from './types';

// 右側通行的正交路口試算。下列上下限是這個範本的幾何適用範圍，並非荷蘭或臺灣法規。
export interface DutchOptions {
  east: number;
  north: number;
  lane: number;
  median: number;
  track: number;
  setback: number;
  radius: number;
  walk: number;
  bikeRadius: number;
  left: boolean[]; // 東、北、西、南進口
  frontage: number;
  pocket: number;
  storage: number;
  taper: number;
}

export const dutchCases: { name:string; description:string; options:DutchOptions }[] = [
  { name:'主次道路', description:'東、西進口增設左轉車道。', options:
    { east:1,north:1,lane:3.1,median:2.5,track:2.4,setback:5,radius:5,walk:3.5,
      bikeRadius:6.1,left:[true,false,true,false],frontage:4.5,pocket:3,storage:24,taper:24 } },
  { name:'緊湊路口', description:'雙向各一車道，縮短行人一次穿越的距離。', options:
    { east:1,north:1,lane:3,median:0,track:2.2,setback:3.5,radius:4,walk:3,
      bikeRadius:6.1,left:[false,false,false,false],frontage:4.5,pocket:3,storage:18,taper:20 } },
];

export const approaches = ['東','北','西','南'];
export const dutchFields: [Exclude<keyof DutchOptions,'left'>,string,number,number][] = [
  ['east','東西向直行車道數／向',1,3],['north','南北向直行車道數／向',1,3],
  ['lane','直行車道寬 (m)',2.5,4.5],['median','最小中央分隔寬 (m)',0,5],
  ['track','單向自行車道寬 (m)',1.5,4],['setback','自行車穿越退縮 (m)',2,8],
  ['radius','轉角島內弧半徑 (m)',2,12],['walk','行穿線寬 (m)',2,6],
  ['bikeRadius','自行車轉彎半徑 (m)',2,14],['frontage','建築線外距 (m)',0,15],
  ['pocket','左轉車道寬 (m)',2.5,4.5],
  ['storage','儲車長度 (m)',8,150],['taper','漸變段長 (m)',8,120],
];

// 自交叉道路兩條車道邊線的交點向外量。內側沿同時相切於兩邊線的圓弧，
// 背側受兩條自行車道內緣限制。以較小圓角切除尖角，預留轉向空間。
function cornerShape(o: DutchOptions): Pt[] {
  const reach = o.setback - 0.2, R = o.radius;
  const angle = Math.asin(Math.max(0,1-reach/R));
  if (angle >= Math.PI/4-0.001) return [];
  const tip = R*(1-Math.cos(angle));
  const back = Math.min(1.6, (reach-tip)*0.4);
  const pts: Pt[] = [];
  const arc = (x:number, y:number, r:number, a:number, b:number) => {
    const n = Math.ceil(Math.abs(b-a)/(2*Math.acos(1-0.001/r)));
    for (let i=0; i<=n; i++) {
      const t = a+(b-a)*i/n;
      pts.push({x:x+r*Math.cos(t),y:y+r*Math.sin(t)});
    }
  };
  arc(reach-back,reach-back,back,Math.PI/2,0);
  if (R < reach-0.001) pts.push({x:reach,y:0});
  arc(R,R,R,-Math.PI/2-angle,-Math.PI+angle);
  if (R < reach-0.001) pts.push({x:0,y:reach});
  return pts;
}

// The minimum radius of the usual quarter-circle cubic occurs *between*
// the endpoints. Evaluate |P'|^3 / |P' × P''| on the unit curve once.
const handleRatio=4/3*Math.tan(Math.PI/8);
const unitMinimum=Math.min(...Array.from({length:2049},(_,i)=>{
  const t=i/2048,u=1-t,k=handleRatio;
  const dx=3*(u*u*k+2*u*t*(1-k)),dy=3*(2*u*t*(1-k)+t*t*k);
  const ddx=6*(u*(1-2*k)-t*(1-k)),ddy=6*(u*(1-k)+t*(2*k-1));
  return Math.hypot(dx,dy)**3/Math.abs(dx*ddy-dy*ddx);
}));

export function cycleGeometry(o:DutchOptions) {
  // Cubic lateral shift with linear x. Peak curvature 6Δ/L² at both ends.
  const shift=o.setback-1.2;
  const length=Math.max(17,Math.sqrt(6*shift*12));
  const minimum=o.bikeRadius*unitMinimum;
  return {length,minimum,inside:minimum-o.track/2,outside:minimum+o.track/2,
    shiftRadius:length**2/(6*shift)};
}

/** 範本座標中的四條街廓折線。x,y 是街角兩個分量的絕對值，endX、endY 固定圖面端點。 */
export interface BlockFrame {x:number;y:number;endX:number;endY:number}
export function blockFrame(o:DutchOptions):BlockFrame {
  const x=arm(o,1).h+o.setback+o.track,y=arm(o,0).h+o.setback+o.track;
  const reach=1.45+o.walk+1.2+(o.left.some(Boolean)?Math.max(40,o.storage+o.taper+15):35);
  return {x:x+o.frontage,y:y+o.frontage,endX:x+reach,endY:y+reach};
}
export function blockGaps(o:DutchOptions,frame:BlockFrame) {
  return {ew:frame.y-arm(o,0).h-o.setback-o.track,ns:frame.x-arm(o,1).h-o.setback-o.track};
}

export function dutchError(o:DutchOptions,frame?:BlockFrame) {
  if (!Array.isArray(o.left) || o.left.length!==4 || o.left.some(v=>typeof v!=='boolean')) return '請確認四個進口的左轉車道配置。';
  for (const [key,label,lo,hi] of dutchFields) {
    if (['pocket','storage','taper'].includes(key) && !o.left.some(Boolean)) continue;
    const n = o[key];
    if (!Number.isFinite(n) || n<lo || n>hi || (['east','north'].includes(key) && !Number.isInteger(n)))
      return label+' 請輸入 '+lo+' 至 '+hi+(['east','north'].includes(key) ? ' 的整數。' : '。');
  }
  if (o.median>0 && o.median<1) return '請將中央分隔寬設為 0 或至少 1 m，以容納範本的島頭。';
  if (o.bikeRadius < o.track/2+1) return '自行車轉彎內緣空間不足。請增加自行車轉彎半徑或縮小自行車道寬。';
  const minimum=(o.bikeRadius-o.track/2)*(1-Math.SQRT1_2)+0.02;
  if (frame) {
    const {ew,ns}=blockGaps(o,frame);
    if (![frame.x,frame.y,frame.endX,frame.endY].every(Number.isFinite) || frame.endX<=frame.x || frame.endY<=frame.y)
      return '固定建築線的範圍無效，請重新選取。';
    if (Math.min(ew,ns)<=minimum) return '固定的示意建築線與自行車道空間不足。請減少退縮、調整車道或解除固定。';
  }
  if (!frame && o.frontage>0 && o.frontage<=minimum)
    return '示意建築線會侵入自行車彎道。請加大外距，或設為 0 自行繪製。';
  const shape = cornerShape(o);
  if (boundaryError(shape) || areaOf(shape)<0.25)
    return '轉角弧與自行車道之間空間不足。請減小內弧半徑，或增加穿越退縮。';
  return '';
}

// 保持兩端直行車道對正。整個路段預留一個附加車道的寬度，僅於有需求的進口開口。
function arm(o:DutchOptions,k:number) {
  const n = k%2 ? o.north : o.east;
  const extra = o.left[k] ? o.pocket : 0;
  const m = (o.median + (o.left[k] || o.left[(k+2)%4] ? o.pocket : 0))/2;
  const h = n*o.lane + m;
  const island = 2*m-extra;
  return { n,m,h,extra,island,carriageway:2*h,corridor:2*(h+o.setback+o.track),
    singleStage:island ? n*o.lane+extra : 2*h, exit:n*o.lane };
}

export function dutchMetrics(o:DutchOptions) {
  const rows = approaches.map((_,i)=>arm(o,i));
  return {rows,cornerArea:areaOf(cornerShape(o)),medians:rows.filter(r=>r.island>0).length};
}

export function dutchPlan(o:DutchOptions,frame?:BlockFrame) {
  const problem = dutchError(o,frame);
  if (problem) throw new RangeError(problem);
  const plan: CadElement[] = [], crossings: CadElement[] = [];
  const { lane,track:w,setback:s,walk,bikeRadius:r } = o;
  const corner = cornerShape(o);
  const a = s+w/2, b = s+w;
  const length = o.left.some(Boolean) ? Math.max(40,o.storage+o.taper+15) : 35;
  for (let k=0;k<4;k++) {
    // 局部 +x 沿路臂遠離路口，+y 指向進口側。
    const pt = (x:number,y:number) => k===0 ? {x,y} : k===1 ? {x:-y,y:x} :
      k===2 ? {x:-x,y:-y} : {x:y,y:-x};
    const {n,m,h,extra,island} = arm(o,k), v = arm(o,(k+1)%4).h;
    const near = v+s, outer = v+b, tangent=v+a+r;
    const ped = outer+1.45, stop = ped+walk+1.2, far = stop+length;
    const inner = m-extra;
    const segment = (type:LineElement['type'],p:Pt,q:Pt) => {
      plan.push({id:newId(type),type,points:[p,q]});
    };
    const refuge = (templateRole:'corner'|'median', points:Pt[]) => {
      plan.push({type:'island', id:newId('refuge'), points, hasHatching:false, laneWidth:0, designVehicle:'passenger',
        refuge:{templateRole,curve:'rolling-v1',radius:DEFAULT_ISLAND_RADIUS,sources:[],sourceKeys:[],clearance:0.3,boundary:points.map(p=>({...p}))}});
    };
    const divider = (points:Pt[]) => plan.push({id:newId('divider'),type:'Sidewalk',separator:true,points});
    const cycle = (points:Pt[]): BicycleLaneElement => {
      const el:BicycleLaneElement = {id:newId('cycle'),type:'bicycle_lane',width:w,trackSurface:true,
        points,cpLeft:[...points],cpRight:[...points]};
      plan.push(el);
      return el;
    };
    // 直行穿越段止於汽車道邊線。每個轉角另以相切的三次貝茲近似 1/4 圓。
    cycle([pt(v+a,-h),pt(v+a,h)]);
    for (const x of [near,outer]) segment('crossing_dashed',pt(x,-h),pt(x,h));
    const local = (x:number,y:number) => pt(v+x,h+y);
    const turn = cycle([local(a+r,a),local(a,a+r)]);
    const handle = handleRatio*r;
    turn.cpRight[0]=local(a+r-handle,a);
    turn.cpLeft[1]=local(a,a+r-handle);
    // 以實際偏移邊線作為共用鋪面的邊界，直行、右彎及銜接面均只計一次。
    const rail = getPathOffsetCurves(turn.points,turn.cpLeft,turn.cpRight,w/2,40);
    const fillet = (x:number,y:number,radius:number,start:number) =>
      Array.from({length:17},(_,i)=>local(x+radius*Math.cos(start-i*Math.PI/32),y+radius*Math.sin(start-i*Math.PI/32)));
    const f = Math.min(1,(r-w/2)*0.6);
    const g = Math.min(1.4,s-0.4,s-corner[0].x);
    const apron = cycle([local(s,0),local(b,0),...fillet(b+f,s-f,f,Math.PI),...rail,
      ...fillet(s-f,b+f,f,0),local(0,b),local(0,s),...fillet(s-g,s-g,g,Math.PI/2)]);
    apron.junction=true;
    refuge('corner',corner.map(p=>local(p.x,p.y)));

    const storageEnd=stop+o.storage, taperEnd=storageEnd+o.taper;
    const padEnd=ped+walk+0.3;
    if (island>0) {
      const left = v+0.45, right = near-0.25;
      const cut = Math.min(0.5,island*0.3,(right-left)*0.3);
      refuge('median',capsule(left,right,-m,inner).map(p=>pt(p.x,p.y)));
      // 自行車穿越帶隔開島頭和人行等候面。保留完整行穿線寬，不與後方分隔帶重疊。
      const nose=outer+1.2, chamfer=0.2;
      crossings.push({id:newId('median-wait'),type:'Sidewalk',landing:true,medianLanding:true,points:[
        pt(nose,-m+chamfer),pt(nose+chamfer,-m),pt(padEnd,-m),pt(padEnd,inner),
        pt(nose+chamfer,inner),pt(nose,inner-chamfer)]});
      // 單向加設時只縮減該進口的中央島寬，對向出口邊線不變。
      divider([pt(padEnd,-m+cut),pt(padEnd+cut,-m),pt(far,-m),pt(far,m),
        ...(extra ? [pt(taperEnd,m),pt(taperEnd,inner)] : []),pt(padEnd+cut,inner),pt(padEnd,inner-cut)]);
    } else if (extra) {
      segment('white_solid',pt(stop,inner),pt(taperEnd,inner));
      divider([pt(taperEnd,-m),pt(far,-m),pt(far,m),pt(taperEnd,m)]);
    } else segment('white_dashed',pt(stop,0),pt(far,0));

    const arrow = (y:number,kind:'left'|'straight'|'straight_right'|'straight_left',x=stop+8) =>
      plan.push({type:'road_arrow',id:newId('arrow'),p:pt(x,y),length:4.5,angle:k*Math.PI/2+Math.PI/2,arrowType:kind});
    if (extra) {
      // 儲車段從停止線量起，三角槽化線為漸變段，近停止線用實線分隔。
      const split = stop+Math.min(12,o.storage/2);
      segment('white_solid',pt(stop,m),pt(split,m));
      segment('white_dashed',pt(split,m),pt(storageEnd,m));
      plan.push({type:'island',id:newId('taper'),hasHatching:true,hatchSpacing:1.7,hatchAngle:45+k*90,
        laneWidth:0,designVehicle:'passenger',points:[pt(storageEnd,inner),pt(taperEnd,inner),pt(taperEnd,m)]});
      arrow(m-extra/2,'left',stop+Math.min(o.storage/2,8));
    }
    for (let i=0;i<n;i++) arrow(m+(i+0.5)*lane,extra && i===n-1 ? 'straight_right' :
      n===1 ? 'straight' : i===0 ? 'straight_left' : i===n-1 ? 'straight_right' : 'straight');

    for (const side of [-1,1]) {
      const shift=cycleGeometry(o).length;
      const start = Math.max(stop+1,tangent+1), end = start+shift;
      const y1 = side*(h+a), y2 = side*(h+1.2+w/2);
      const path = cycle([pt(tangent,y1),pt(start,y1),pt(end,y2),pt(far,y2)]);
      path.cpRight[1]=pt(start+shift/3,y1);
      path.cpLeft[2]=pt(end-shift/3,y2);
      const inside = getPathOffsetCurves(path.points,path.cpLeft,path.cpRight,-side*(w/2+0.18),24);
      const pad = (x:number,d:number) => pt(x,side*(h+d));
      // 穿越線端點留出人行等候區，分隔帶不橫斷行人路徑。
      plan.push({id:newId('landing'),type:'Sidewalk',landing:true,points:[
        pad(outer+1.2,0),pad(padEnd,0),pad(padEnd,s-0.18),pad(outer+1.2,s-0.18)]});
      divider([pad(padEnd,0.15),pad(padEnd,s-0.18),...inside.filter(p=>
        p.x*pt(1,0).x+p.y*pt(1,0).y>Math.max(padEnd,start)-0.001),pad(far,0.15)]);
      segment('white_solid',pt(outer,side*h),pt(far,side*h));
      for (let i=1;i<n;i++) segment('white_dashed',pt(stop,side*(m+i*lane)),pt(far,side*(m+i*lane)));
    }
    const crossing = (y1:number,y2:number) => plan.push({
      type:'crosswalk',id:newId('zebra'),pA1:pt(ped,y1),pA2:pt(ped,y2),
      pB1:pt(ped+walk,y1),pB2:pt(ped+walk,y2),stripeWidth:0.4,stripeGap:0.4,
    });
    if (island>0) { crossing(-h,-m); crossing(inner,h); } else crossing(-h,h);
    segment('stop_line',pt(stop,inner),pt(stop,h));
    // 四個獨立、可改繪的示意街廓。與自行車道最外緣的水平／垂直距離由使用者給定。
    if (frame || o.frontage>0) {
      const block=frame??blockFrame(o);
      const {x,y,endX,endY}=block;
      const corners=k%2 ? [pt(endY,x),pt(y,x),pt(y,endX)] : [pt(endX,y),pt(x,y),pt(x,endY)];
      plan.push({type:'BuildingLine',id:newId('block'),points:corners});
    }
  }
  return plan.concat(crossings);
}

// 用四面示意建築線和四條停止線界定路口，教學起始圖不設任何實體島頭。
export function wholeJunctionPlan() {
  // Keep the original 12-path teaching exercise reproducible across versions.
  const base={...dutchCases[0].options,bikeRadius:5},frame=blockFrame(base);
  const items=dutchPlan({...base,setback:6.5},frame).filter(e=>e.type!=='island'||!e.refuge);
  const stops=items.filter((e):e is LineElement=>e.type==='stop_line').flatMap(e=>e.points!);
  const x=Math.max(...stops.map(p=>p.x)), y=Math.max(...stops.map(p=>p.y)),a=frame.x,b=frame.y;
  const boundary=[[-a,-y],[a,-y],[a,-b],[x,-b],[x,b],[a,b],[a,y],[-a,y],[-a,b],[-x,b],[-x,-b],[-a,-b]]
    .map(([x,y])=>({x:+x.toFixed(6),y:+y.toFixed(6)}));
  return {items,boundary};
}
