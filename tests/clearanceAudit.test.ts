import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditInput,runAudit,auditReplacements,auditCsv,type AuditInput} from '../src/clearanceAudit';
import {dutchPlan,dutchCases} from '../src/dutch';
import {junctionExample} from '../src/designExample';
import {SimStore} from '../src/simulation/store';
import {projectError} from '../src/projectCheck';
import {transformElement} from '../src/transform';
import {bboxOf} from '../src/simulation/geom';
import type {CadElement, Point2D} from '../src/types';

const box=(x:number,y:number,w:number,h:number)=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
const pad:CadElement={id:'demo-pad',type:'Sidewalk',landing:true,points:box(0,0,10,10)};
const makeInput=(points:Point2D[],elements:CadElement[]=[pad]):AuditInput=>({
  elements,unavailable:[],floor:0.3,islandIsHard:false,
  paths:[{key:'p|v',pathId:'p',vehicleId:'v',name:'西向左轉',vehicle:'車種',guide:[],hulls:[
    {pts:points,bbox:bboxOf(points),pose:9,comp:'mirror',s:12.8},
  ]}],
});

test('八組教學車流同時檢查三十六項實體，六座島體及兩處等候區退讓後重算',()=>{
  const {doc}=junctionExample(),st=new SimStore();
  st.load(doc);
  const originals=dutchPlan(dutchCases[0].options);
  const json=JSON.stringify(originals);
  const input=auditInput(originals,doc,st.getResults());
  assert.equal(input.paths.length,8);
  const report=runAudit(input);
  assert.equal(report.rows.length,36);
  assert.equal(report.rows.filter(r=>r.kind==='intrusion').length,4);
  assert.equal(report.rows.filter(r=>r.kind==='clearance').length,4);
  assert.equal(report.rows[0].proposal!.area.toFixed(3),'10.263');
  assert.equal(report.rows.filter(r=>r.label==='行人等候區' && r.hits.length)[0].minimum!.toFixed(3),'0.201');
  const modified=auditReplacements(report,report.rows.map(r=>r.id));
  assert.equal(modified.length,8);
  const next=originals.map(e=>modified.find(x=>x.id===e.id) ?? e);
  assert.equal(JSON.stringify(originals),json);
  assert.equal(projectError({cad:{elements:next}}),'');
  assert.equal(next.filter(e=>e.type==='island' && e.previousRefuge).length,6);
  assert.equal(next.filter(e=>e.type==='Sidewalk' && e.landingCut).length,2);
  assert.ok(runAudit({...input,elements:next}).rows.every(r=>r.kind==='clear'));
  assert.equal(auditReplacements(report,[modified[2].id,modified[2].id,'absent']).length,1);
});

test('隱藏、未完成及空白路徑均不會被當成完整結果，無車流不得宣稱通過',()=>{
  const {doc}=junctionExample(),st=new SimStore();
  doc.paths[0].visible=false;
  st.load(doc);
  const list=st.getResults().slice(0,-1);
  list[0]={...list[0],partial:true};
  const input=auditInput([pad],doc,list);
  assert.equal(input.unavailable.length,3);
  assert.equal(input.paths.length,5);
  const report=runAudit({...makeInput(box(-1,2,4,2)),unavailable:input.unavailable});
  assert.ok(report.rows[0].hits.length>0);
  assert.equal(report.rows[0].proposal,undefined);
  assert.deepEqual(auditReplacements(report,[pad.id]),[]);
  assert.throws(()=>runAudit({...input,paths:[]}),/至少一組/);
  for(const gap of [-1,0.2,NaN,Infinity,22]) assert.throws(()=>runAudit(input,gap),/淨距/);
});

test('只裁切可辨識的等候區與庇護島，保留建築線、一般鋪面、實體分隔帶及槽化線',()=>{
  const others:CadElement[]=[
    {id:'block',type:'BuildingLine',points:[{x:0,y:0},{x:0,y:12}]},
    {id:'walk',type:'Sidewalk',points:box(0,0,10,10)},
    {id:'sep',type:'Sidewalk',separator:true,points:box(0,0,10,10)},
    {id:'paint',type:'island',points:box(0,0,10,10),hasHatching:false,laneWidth:0,designVehicle:'passenger'},
    {id:'landing-rc2-15',type:'Sidewalk',points:box(0,0,10,10)},
  ];
  const input=makeInput(box(-1,1,5,6),others);
  const report=runAudit(input);
  assert.equal(report.rows.length,4);
  assert.deepEqual(report.rows.filter(r=>r.proposal).map(r=>r.id),['landing-rc2-15']);
  assert.equal(report.rows[0].hits[0].firstStation,12.8);
  const island=runAudit({...input,islandIsHard:true}).rows.find(r=>r.id==='paint')!;
  assert.equal(island.kind,'intrusion');
  assert.equal(island.proposal,undefined);
});

test('帶孔、分裂、全覆蓋、自交及接觸後無法退讓的圖形不提供批次建議',()=>{
  for(const h of [box(1,2,4,4),box(5,-1,3,12),box(-1,-1,12,12)]) {
    const row=runAudit(makeInput(h)).rows[0];
    assert.equal(row.kind,'intrusion');
    assert.equal(row.proposal,undefined);
    assert.ok(row.reason);
  }
  const [a,b,c,d]=box(0,0,4,4);
  const r=runAudit(makeInput(box(-1,-1,2,3),[{type:'Sidewalk',id:'bad',points:[a,c,b,d]}])).rows[0];
  assert.equal(r.kind,'invalid');
});

test('原設計淨距不會被降低，舊路徑缺漏禁止覆寫，旋轉及匯入同步檢查前版',()=>{
  const first=runAudit(makeInput(box(-2,-1,3,12)),0.7).rows[0];
  const element=first.proposal!.element;
  assert.ok(element.type==='Sidewalk' && element.landingCut);
  const moved=transformElement(element,2,3,Math.PI/2,{x:0,y:0});
  assert.deepEqual(moved.landingCut.previous[1],{x:2,y:13});
  const input=makeInput(box(-1,1,3,5),[element]);
  assert.equal(runAudit(input).rows[0].required,0.7);
  input.paths[0].key='q|v';
  const row=runAudit(input).rows[0];
  assert.match(row.reason!,/缺少前次裁切/);
  assert.equal(row.proposal,undefined);
  moved.landingCut.previous=[];
  assert.match(projectError({cad:{elements:[moved]}}),/裁切紀錄/);
});

test('檢核表保留每一組衝突，處理公式、逗點、引號與極遠圖形',()=>{
  const input=makeInput(box(-1,3,4,2));
  input.paths.push({...input.paths[0],key:'other',name:' =HYPERLINK("test")'});
  const report=runAudit(input);
  const csv=auditCsv(input,report,'=專案');
  assert.ok(csv.includes("\"'=專案\"") && csv.includes("' =HYPERLINK(\"\"test\"\"") && csv.includes('12.800'));
  assert.equal(report.rows[0].hits.length,2);
  const far=runAudit(makeInput(box(-100,-100,1,1))).rows[0];
  assert.equal(far.kind,'clear');
  assert.equal(far.minimum,null);
});
