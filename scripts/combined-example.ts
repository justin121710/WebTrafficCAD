import assert from 'node:assert/strict';
import type {CadElement, IslandElement} from '../src/types';
import {projectError} from '../src/projectCheck';
import {refugeDesign, replaceRefuge} from '../src/refugeDesign';
import {loadSimulation} from '../src/simulation/persist';
import {exportableEntries} from '../src/simulation/exportPrims';
import {SimStore} from '../src/simulation/store';
import {reviewRefuge} from '../src/refugeReview';
import {checkClearance} from '../src/simulation/analysis';
import {buildObstacles} from '../src/simulation/obstacles';
import {frontagePoints,streetDifference,reservedSurfaces} from '../src/street';
import {DEFAULT_DRIVE,PATH_COLORS} from '../src/simulation/model';
import {areaOf,findRefuges} from '../src/refuge';

// 只針對隨包的主次道路教學圖。這些是指定的路徑，並非由圖元推斷實際車流。
export function combinedExample(plan: {cad:{elements:CadElement[]; streetBrief:{role:number;notes:string}};simulation:unknown;projectName:string}) {
  const els = plan.cad.elements;
  const doc=loadSimulation(plan.simulation);
  for (const sign of [1,-1]) {
   const add=(name:string,points:number[][],R=12)=>{
    const idx=doc.paths.length;
    doc.paths.push({id:'example-'+idx,name,color:PATH_COLORS[idx%PATH_COLORS.length],vehicleIds:['aashto-p'],visible:true,locked:false,drive:{...DEFAULT_DRIVE},source:{kind:'polyline',nodes:points.map(([x,y])=>({p:{x:x*sign,y:y*sign},R,Ls:0}))}});
   };
   const ew=sign===1?'東側':'西側',ns=sign===1?'北側':'南側';
   add(ew+'直行',[[33,4.3],[-33,4.3]]);
   add(ns+'直行',[[-2.8,33],[-2.8,-33]]);
   add(ew+'左轉',[[33,1.25],[-2.8,1.25],[-2.8,-33]],10);
   add(ew+'右轉',[[33,4.3],[2.8,4.3],[2.8,33]],8);
  }
  doc.settings.display={...doc.settings.display,poses:false,showInCad:true,wheelTracks:false,axleTracks:false};
  const gap=0.3;
  doc.settings.bufferM=gap;
  plan.simulation=doc;
  plan.cad.streetBrief={role:0,notes:'教學路徑僅涵蓋四向直行、東西側進口左右轉。假設前軸右轉半徑 8 m、左轉半徑 10 m，僅用小客車。請另核對未納入的方向、車種、標線、等候及穿越衝突。'};
  plan.projectName='荷式路口 · 掃掠裁切前';
  const before=JSON.stringify(plan,null,2);
  const store=new SimStore();
  store.load(doc);
  const entries=exportableEntries(store);
  assert.equal(entries.length,8);
  assert.ok(entries.every(e=>e.result.status==='ok' && !e.result.metrics.jackknife));
  const hulls=entries.flatMap(e=>e.result.hulls.map(h=>h.pts));
  const csv=['檢核對象,圖元識別碼,裁切前面積 (m²),裁切後面積 (m²),裁切前衝突路徑,裁切後最小淨距 (m),要求淨距 (m)'];
  const sides=['東','北','西','南'], corners=['東北','西北','西南','東南'];
  let k=0,changed=0;
  function revise(el:IslandElement) {
    const review=reviewRefuge(el,doc,entries);
    const issues=review.rows.filter(e=>e.warning);
    const boundary=el.points;
    const area=areaOf(boundary);
    let next=el;
    if(issues.length){
      const r=findRefuges({boundary,hulls,clearance:gap});
      assert.ok(!r.error,r.error);
      assert.equal(r.candidates.length,1);
      assert.equal(r.holes,0);
      next=replaceRefuge(el,{points:r.candidates[0].points,refuge:refugeDesign(boundary,gap,0,entries,entries,el.refuge)});
      changed++;
    }
    const after=reviewRefuge(next,doc,entries);
    assert.ok(after.rows.every(e=>e.usable && !e.warning));
    const minimum=checkClearance(entries.flatMap(e=>e.result.hulls),buildObstacles([next],{islandIsHard:true}),gap).minClearance;
    const name=el.refuge!.templateRole==='corner' ? corners[k]+'轉角保護島' : sides[k++]+'側中央島';
    csv.push([name,el.id,area.toFixed(3),areaOf(next.points).toFixed(3),issues.map(r=>r.entry.path.name).join('、')||'無',
      minimum===null ? '大於 3' : minimum.toFixed(3),gap].join(','));
    return next;
  }
  const work=els.map(el=>el.type==='island' && el.refuge ? revise(el) : el);
  assert.equal(k,4);
  assert.equal(changed,6);
  // 另檢查等候區；即使島體已退讓，車輛後輪差仍可能使等候區邊緣淨距不足。
  const envelopes=entries.flatMap(e=>e.result.hulls);
  let trimmed=0;
  for (const [i,pad] of work.entries()) {
    if (pad.type!=='Sidewalk' || pad.separator || !pad.points) continue;
    const test=(e:CadElement)=>checkClearance(envelopes,buildObstacles([e],{islandIsHard:false}),gap);
    const initial=test(pad);
    if (!initial.conflicts.length) continue;
    const r=findRefuges({boundary:pad.points,hulls,clearance:gap});
    assert.equal(r.candidates.length,1);
    assert.equal(r.holes,0);
    const candidate=r.candidates[0];
    work[i]={...pad,points:candidate.points};
    const dist=test(work[i]).minClearance;
    assert.ok(dist!==null && dist>=gap-1e-8);
    const affected=entries.filter(e=>checkClearance(e.result.hulls,buildObstacles([pad],{islandIsHard:false}),gap).conflicts.length);
    csv.push([pad.points[0].y>0 ? '北側東端等候區' : '南側西端等候區',pad.id,areaOf(pad.points).toFixed(3),candidate.area.toFixed(3),
      affected.map(e=>e.path.name).join('、'),dist.toFixed(3),gap].join(','));
    trimmed++;
  }
  assert.equal(trimmed,2);
  const reserved=reservedSurfaces(work);
  for (const line of els.filter(x=>x.type==='BuildingLine')) {
    const r=streetDifference({line:frontagePoints(line),side:1,depth:14,clearance:gap,hulls,reserved});
    assert.ok(!r.error,r.error);
    assert.equal(r.kept.length,1);
    work.push({type:'Sidewalk',id:'walk-'+line.id,points:r.kept[0].points,
      walkSource:{lineId:line.id,depth:14,side:1,clearance:gap,sources:entries.map(e=>e.path.name+' · '+e.result.vehicle.name)}});
  }
  const check=checkClearance(entries.flatMap(e=>e.result.hulls),buildObstacles(work,{islandIsHard:false}),gap);
  assert.deepEqual(check.conflicts.filter(c=>c.kind==='hard'),[]);
  plan.cad.elements=work;
  plan.projectName='荷式路口 · 人行道與島體修整';
  plan.cad.streetBrief.notes+=' 依本組掃掠退讓六座島體和兩處等候區，四面建築線朝道路側延伸 14 m。仍須核對調整後的等候容量、過街銜接、視距和可施工性。';
  assert.equal(projectError(plan),'');
  return {before,after:JSON.stringify(plan,null,2),csv:'\ufeff'+csv.join('\r\n')+'\r\n'};
}
