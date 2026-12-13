import assert from 'node:assert/strict';
import type {CadElement} from '../src/types';
import {projectError} from '../src/projectCheck';
import {junctionExample} from '../src/designExample';
import {dutchCases,dutchPlan,blockFrame} from '../src/dutch';
import type {WaitingRule} from '../src/waiting';
import {auditInput,auditReplacements,runAudit,waitingIssue} from '../src/clearanceAudit';
import {SimStore} from '../src/simulation/store';
import {checkClearance} from '../src/simulation/analysis';
import {buildObstacles} from '../src/simulation/obstacles';
import {frontagePoints,streetDifference,reservedSurfaces} from '../src/street';

// 範例直接呼叫全圖淨距功能。僅預設主次道路適用這組指定座標。
export function combinedExample(plan: {
  cad:{elements:CadElement[];streetBrief:{role:number;notes:string;waiting?:WaitingRule}};simulation:unknown;projectName:string;
}, alternative=false) {
  const {doc,notes}=junctionExample();
  plan.simulation=doc;
  plan.cad.streetBrief={role:0,notes};
  plan.projectName='荷式路口 · 掃掠裁切前';
  const rule={diameter:2,ring:0.2,keepCrossing:true};
  if (alternative) {
    const options=dutchCases[0].options;
    const drawing=dutchPlan({...options,setback:6.5},blockFrame(options));
    const lines=(items:CadElement[])=>items.filter(e=>e.type==='BuildingLine').map(e=>e.points);
    assert.deepEqual(lines(drawing),lines(plan.cad.elements));
    plan.cad.elements=drawing;
    plan.projectName='荷式路口 · 固定街廓退縮 6.5 m';
    plan.cad.streetBrief.waiting=rule;
    plan.cad.streetBrief.notes+=' 固定示意建築線及八條軌跡，穿越退縮從 5 m 調為 6.5 m，自行車道外距從 4.5 m 減至 3 m。試放淨圓 2 m，單側留設 0.2 m，僅為平面試算。請核對繞行、號誌、視距、行人等候與自行車交織。';
  }
  const before=JSON.stringify(plan,null,2);
  const store=new SimStore();
  store.load(doc);
  const input=auditInput(plan.cad.elements,doc,store.getResults());
  const report={...runAudit(input),rule:plan.cad.streetBrief.waiting};
  assert.equal(report.rows.filter(r=>r.waiting).length,20);
  assert.equal(report.rows.filter(r=>waitingIssue(r,rule)).length,alternative?0:4);
  assert.equal(report.used,8);
  assert.equal(report.rows.length,36);
  assert.equal(report.rows.filter(r=>r.kind==='intrusion').length,4);
  assert.equal(report.rows.filter(r=>r.kind==='clearance').length,alternative?2:4);
  const proposals=auditReplacements(report,report.rows.map(r=>r.id));
  assert.equal(proposals.filter(e=>e.type==='Sidewalk' && e.landingCut).length,alternative?0:2);
  assert.equal(proposals.filter(e=>e.type==='island' && e.previousRefuge).length,6);
  const work=input.elements.map(e=>proposals.find(x=>x.id===e.id) ?? e);
  const envelopes=input.paths.flatMap(p=>p.hulls);
  const hulls=envelopes.map(h=>h.pts);
  const gap=report.gap;
  for (const line of input.elements.filter(e=>e.type==='BuildingLine')) {
    const r=streetDifference({line:frontagePoints(line),side:1,depth:14,clearance:gap,hulls,reserved:reservedSurfaces(work)});
    assert.ok(!r.error,r.error);
    assert.equal(r.kept.length,1);
    work.push({type:'Sidewalk',id:'walk-'+line.id,points:r.kept[0].points,
      walkSource:{lineId:line.id,depth:14,side:1,clearance:gap,sources:input.paths.map(p=>p.name+' · '+p.vehicle)}});
  }
  const check=checkClearance(envelopes,buildObstacles(work,{islandIsHard:false}),gap);
  assert.deepEqual(check.conflicts.filter(c=>c.kind==='hard'),[]);
  const after=runAudit({...input,elements:work});
  assert.ok(after.rows.every(r=>r.kind==='clear'));
  assert.equal(after.rows.length,40);
  assert.equal(after.rows.filter(r=>waitingIssue(r,rule)).length,alternative?0:4);
  plan.cad.elements=work;
  plan.projectName=alternative?'荷式路口 · 退縮 6.5 m 與等候空間':'荷式路口 · 人行道與島體修整';
  plan.cad.streetBrief.notes+=(alternative?' 依本組掃掠退讓六座島體。':' 依本組掃掠退讓六座島體和兩處等候區。兩座中央島頭試放直徑不足 2.4 m，兩處路側等候面無法與行穿線全寬銜接。')+'四面建築線朝道路側延伸 14 m。仍須核對調整後的等候容量、過街銜接、視距和可施工性。';
  assert.equal(projectError(plan),'');
  return {before,after:JSON.stringify(plan,null,2)};
}
