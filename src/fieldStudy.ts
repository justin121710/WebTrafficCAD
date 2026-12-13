import {auditInput,runAudit} from './clearanceAudit';
import {fitNewPavements} from './junctionSpace';
import {SimStore} from './simulation/store';
import {incomplete} from './waiting';
import {boundaryError} from './refuge';

import {approaches,blockFrame,dutchMetrics,dutchPlan,type DutchOptions,type BlockFrame} from './dutch';
import {emptyDoc,DEFAULT_DRIVE,PATH_COLORS} from './simulation/model';
import {getPathOffsetCurves} from './geometry';
import {newId} from './simulation/model';
import type {BicycleLaneElement,Point2D} from './types';

// Approximate dimensions measured from the two reference views. Local coordinates in metres.
export const aerialOptions:DutchOptions={
  east:1,north:2,lane:3.5,median:3.6,track:2.3,setback:7.5,radius:6,walk:3.2,
  bikeRadius:6.1,left:[true,false,true,false],frontage:4.6,pocket:3.5,storage:24,taper:20,
};
export const studyVehicles=['aashto-p','aashto-bus','aashto-su9'];

export function studyPlan(o:DutchOptions, frame:BlockFrame=blockFrame(o)){
  const {rows}=dutchMetrics(o);
  const items=dutchPlan(o,frame).filter(e=>e.type!=='island'||!e.refuge);
  // Chamfer each block individually, retaining the street frontage beyond the junction.
  const cuts=[7,3.5,5,8];
  const stop=(k:number)=>rows[(k+1)%4].h+o.setback+o.track+1.45+o.walk+1.2;
  const u=stop(0),v=stop(1);
  const boundary:Point2D[]=[];
  let i=0;
  const tracks=items.filter((e):e is BicycleLaneElement=>e.type==='bicycle_lane');
  const rails=(e:BicycleLaneElement,side:number)=>getPathOffsetCurves(e.points,e.cpLeft,e.cpRight,side*o.track/2,40);
  const turns=tracks.filter(t=>t.points.length===2&&t.cpRight[0]!==t.points[0]);
  const links=tracks.filter(t=>t.points.length===4);
  for (const item of items.slice()) {
    if (item.type!=='BuildingLine') continue;
    const [p,q,r]=item.points!;
    const cut=(a:Point2D)=>({x:q.x+Math.sign(a.x-q.x)*cuts[i],y:q.y+Math.sign(a.y-q.y)*cuts[i]});
    const a=cut(p),b=cut(r);
    item.points=[p,a,b,r];
    // Travel around the outside edge of the bicycle pavement back to the block.
    const vertical=rails(links[((i+1)%4)*2],-1).reverse();
    const turn=rails(turns[i],-1).reverse();
    const horizontal=rails(links[i*2+1],1);
    const pointsOnWalk=[p,a,b,r,...vertical,...turn.slice(1),...horizontal.slice(1)];
    items.push({type:'Sidewalk',id:newId('walk'),points:pointsOnWalk});
    // Clip the chamfer to the two stop planes even if a corner is entirely
    // beyond them. Construct NE, NW, SW, SE in CCW order.
    const sx=Math.sign(q.x),sy=Math.sign(q.y);
    const h=Math.max(0,u-frame.x),k=Math.max(0,v-frame.y);
    const at=(x:number,y:number)=>({x:sx*x,y:sy*y});
    const points=h+k<=cuts[i] || !h || !k ? [at(u,v)] : [
      ...h>cuts[i]?[at(u,frame.y)]:[],
      at(frame.x+Math.min(h,cuts[i]),frame.y+Math.max(0,cuts[i]-h)),
      at(frame.x+Math.max(0,cuts[i]-k),frame.y+Math.min(k,cuts[i])),
      ...k>cuts[i]?[at(frame.x,v)]:[],
    ];
    boundary.push(...(i%2?points.reverse():points));
    i++;
  }
  return {items,boundary};
}

export function studyPaths(o:DutchOptions,vehicleIds=studyVehicles,right=12.8,left=12.2){
  const {rows}=dutchMetrics(o);
  const doc=emptyDoc();
  doc.settings.display={...doc.settings.display,poses:false,showInCad:false,wheelTracks:false,axleTracks:false};
  doc.settings.bufferM=0.3;
  rows.forEach((arm,k)=>{
    const next=rows[(k+1)%4],d=arm.m+o.lane/2,exit=next.m+o.lane/2;
    const reach=next.h+o.setback+o.track+1.45+o.walk+1.2+Math.min(18,o.storage);
    const stop=arm.h+o.setback+o.track+1.45+o.walk+1.2+18;
    const pt=(x:number,y:number)=>k===0?{x,y}:k===1?{x:-y,y:x}:k===2?{x:-x,y:-y}:{x:y,y:-x};
    const add=(name:string,pts:Point2D[],R=14)=>{
      const i=doc.paths.length;
      doc.paths.push({id:'aerial-'+i,name:approaches[k]+'側'+name,color:PATH_COLORS[i%PATH_COLORS.length],
        vehicleIds:[...vehicleIds],visible:true,locked:false,drive:{...DEFAULT_DRIVE},
        source:{kind:'polyline',nodes:pts.map(p=>({p,R,Ls:0}))}});
    };
    for(let j=0;j<arm.n;j++){
      const y=d+j*o.lane;
      add('直行'+(arm.n>1?j+1:''),[pt(reach,y),pt(-reach,y)]);
    }
    const y=arm.extra?arm.m-arm.extra/2:d;
    add('左轉',[pt(reach,y),pt(-exit,y),pt(-exit,-stop)],left);
    const x=next.h-o.lane/2,t=arm.h-o.lane/2;
    add('右轉',[pt(reach,t),pt(x,t),pt(x,stop)],right);
  });
  return doc;
}

export type StudyResult=ReturnType<typeof studyPlan> & {doc:ReturnType<typeof studyPaths>; trimmed:number};

export interface StudyInput {o:DutchOptions;frame?:BlockFrame;vehicleIds:string[]}
export function buildStudy({o,frame,vehicleIds}:StudyInput):StudyResult {
    if (!vehicleIds.length || !vehicleIds.every(id=>studyVehicles.includes(id)))
      throw new Error('請選擇設計車種。');
    const {items,boundary}=studyPlan(o,frame);
    if(boundaryError(boundary)||items.some(e=>e.type==='Sidewalk'&&boundaryError(e.points!)))
      throw new Error('圖面邊界折返，請重新固定建築線或調整退縮。');
    const doc=studyPaths(o,vehicleIds);
    const sim=new SimStore();
    sim.load(doc);
    const data=auditInput(items,doc,sim.getResults());
    const fitted=fitNewPavements(data);
    const audit=runAudit({...data,elements:fitted});
    if (audit.rows.some(r=>r.kind!=='clear')) throw new Error('仍有實體淨距不足，請增加車道寬或退縮。');
    if (audit.rows.some(r=>r.link&&incomplete(r.link,true))) throw new Error('行穿線未完整銜接等候區，請增加路幅或退縮。');
    return {items:fitted,boundary,doc,trimmed:fitted.filter((e,i)=>e.type==='Sidewalk'&&e!==items[i]).length};
}
