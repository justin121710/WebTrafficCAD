import {test} from 'node:test';
import assert from 'node:assert/strict';
import {contact,crossingEdges,incomplete,measureRoom,fit,targetDiameter,validRule} from '../src/waiting';
import {blockFrame,blockGaps,dutchCases,dutchError,dutchPlan} from '../src/dutch';
import {projectError} from '../src/projectCheck';
import {readStreetBrief} from '../src/street';
import {auditCsv,auditInput,auditReplacements,reviewSpace,waitingIssue,type AuditInput} from '../src/clearanceAudit';
import {pointInPolygon,distanceToPolygonEdges,closestOnSegment,bboxOf} from '../src/simulation/geom';
import {junctionExample} from '../src/designExample';
import {SimStore} from '../src/simulation/store';
import type {CadElement,Point2D,LineElement} from '../src/types';

const pts=(coords:number[][])=>coords.map(([x,y])=>({x,y}));
const options=dutchCases[0].options,rule={diameter:2,ring:0.2};
const linePoints=(els:CadElement[])=>els.filter(e=>e.type==='BuildingLine').map(e=>e.points);

test('凹形狹道、長方形及旋轉後的大地座標均以圓心到最近邊量測，下界確實能容納',()=>{
  const l=pts([[0,0],[8,0],[8,2],[2,2],[2,8],[0,8]]);
  const triangle=pts([[0,0],[3,0],[0,4]]);
  for(const [p,exact] of [[l,4*(2-Math.SQRT2)],[triangle,2],[pts([[0,0],[600,0],[600,1.2],[0,1.2]]),1.2]] as [Point2D[],number][]) {
    for (const theta of [0,0.473,Math.PI/2,2.8]){
      const c=Math.cos(theta),s=Math.sin(theta);
      const poly=p.map(({x,y})=>({x:234567+x*c-y*s,y:2654321+x*s+y*c})).reverse();
      const room=measureRoom(poly);
      assert.ok(pointInPolygon(room.center,poly));
      assert.ok(room.diameter<=2*distanceToPolygonEdges(room.center,poly)+1e-8);
      assert.ok(room.diameter<=exact+1e-8 && room.upper>=exact-1e-8);
      assert.ok(room.upper-room.diameter<0.0013);
    }
  }
});

test('未完成搜尋不得把下界當作最大值，臨界列為需複核',()=>{
  const limited=measureRoom(pts([[0,0],[3,0],[0,4]]),0);
  assert.equal(fit(limited,rule),'uncertain');
  assert.equal(fit(limited,{diameter:4,ring:0}),'short');
  const exact=measureRoom(pts([[0,0],[8,0],[8,2.4],[0,2.4]]));
  assert.equal(targetDiameter(rule),2.4);
  assert.equal(fit(exact,rule),'fits');
  assert.equal(fit(exact),'measure');
});

test('試放條件和現勘備註共存，阻擋受損條件，舊專案不預設限制',()=>{
  assert.deepEqual(readStreetBrief({role:2,notes:'東側',waiting:rule}),{role:2,notes:'東側',waiting:rule});
  assert.equal(readStreetBrief().waiting,undefined);
  for (const waiting of [{diameter:0,ring:1},{diameter:0.1234,ring:0},{diameter:2,ring:-0.1},{diameter:3,ring:NaN},false]) {
    assert.equal(validRule(waiting),false);
    assert.match(projectError({cad:{elements:[],streetBrief:{waiting}}}),/試放條件/);
  }
});

test('固定街廓後修改穿越帶及非對稱道路，四面建築線不移動且超出時攔截',()=>{
  const frame=blockFrame(options),original=linePoints(dutchPlan(options));
  const next={...options,setback:6.5};
  assert.deepEqual(linePoints(dutchPlan(next,frame)),original);
  assert.ok(Math.abs(blockGaps(next,frame).ew-3)<1e-9);
  const asym={...options,left:[false,false,false,false],lane:3.2};
  assert.deepEqual(linePoints(dutchPlan(asym,frame)),original);
  const wide={...options,east:3};
  assert.match(dutchError(wide,frame),/固定/);
  assert.throws(()=>dutchPlan(wide,frame),RangeError);
});

test('中央等候區全寬銜接兩段斑馬線，與島頭分開，無軌跡也可量測',()=>{
  for (const design of [options,dutchCases[1].options,{...options,left:[true,false,false,false],walk:6}]) {
    const elements=dutchPlan(design);
    const pads=elements.filter(e=>e.type==='Sidewalk'&&e.medianLanding) as LineElement[];
    assert.equal(pads.length,design.median?4:0);
    const stripes=elements.filter(e=>e.type==='crosswalk');
    for (const pad of pads) {
      const pts=pad.points!;
      const touches=(p:Point2D)=>pts.some((q,i)=>closestOnSegment(p,q,pts[(i+1)%pts.length]).d<1e-8);
      assert.equal(stripes.filter(z=>touches(z.pA1)&&touches(z.pB1)||touches(z.pA2)&&touches(z.pB2)).length,2);
    }
    const input:AuditInput={elements,paths:[],floor:0.3,islandIsHard:false,unavailable:[]};
    const report=reviewSpace(input);
    assert.equal(report.rows.length,12+pads.length*2);
    assert.ok(report.rows.every(r=>r.room && r.kind==='unassessed' && !r.proposal));
    assert.ok(auditCsv(input,report,'練習').includes('未檢核車流'));
    if (!pads.length) continue;
    const p=pads[0].points!;
    const hit=reviewSpace({...input,paths:[{pathId:'a',vehicleId:'p',key:'a|p',name:'測試',vehicle:'車',guide:[],
      hulls:[{pts:p,bbox:bboxOf(p),pose:0,s:0,comp:'mirror'}]}]});
    const row=hit.rows.find(r=>r.id===pads[0].id)!;
    assert.equal(row.kind,'intrusion');
    assert.match(row.reason!,/行人路徑/);
    assert.equal(row.proposal,undefined);
  }
});

test('同一建築線與八條軌跡比較兩種穿越退縮，只允許可容納的方案更新',()=>{
  const {doc}=junctionExample(),st=new SimStore();
  st.load(doc);
  for(const setback of [5,6.5]) {
    const elements=dutchPlan({...options,setback},blockFrame(options));
    const input=auditInput(elements,doc,st.getResults());
    const report={...reviewSpace(input),rule};
    assert.equal(report.rows.filter(r=>r.room).length,20);
    const issues=report.rows.filter(r=>waitingIssue(r,rule));
    assert.deepEqual(issues.map(r=>r.index),setback===5?[10,26]:[]);
    assert.equal(report.rows.find(r=>r.index===10)!.proposal!.room.diameter,setback===5?2.301:2.442);
    const strict={...report,rule:{...rule,keepCrossing:true}};
    assert.deepEqual(strict.rows.filter(r=>waitingIssue(r,strict.rule)).map(r=>r.index),setback===5?[10,26,12,28]:[]);
    assert.equal(auditReplacements(strict,report.rows.map(r=>r.id)).length,setback===5?4:6);
    const updates=auditReplacements(report,report.rows.map(r=>r.id));
    assert.equal(updates.length,6);
    assert.ok(!updates.some(e=>issues.some(r=>r.id===e.id)));
    const after=reviewSpace({...input,elements:elements.map(e=>updates.find(a=>a.id===e.id)??e)});
    assert.equal(after.rows.filter(r=>r.kind!=='clear').length,setback===5?2:0);
    assert.equal(auditCsv(input,report,'測試').match(/暫停/g)?.length??0,setback===5?2:0);
  }
});

test('行穿線共邊可跨節點合併，分離片段與單點不合併，失去銜接仍列出原端線',()=>{
  const start={x:0,y:0},end={x:0,y:4};
  const full=pts([[0,0],[0,2],[0,4],[1,4],[1,0]]);
  const split=pts([[0,0],[0,1],[0.5,1],[0.5,2],[0,2],[0,4],[1,4],[1,0]]);
  const missed=pts([[0,0],[0.5,4],[1,4],[1,0]]);
  const rotated=(p:Point2D)=>({x:0.8*p.x-0.6*p.y+12345,y:0.6*p.x+0.8*p.y+45678});
  assert.equal(contact(full,start,end).length,4);
  assert.equal(contact(split,end,start).length,2);
  assert.equal(contact(missed,start,end).length,0);
  assert.ok(Math.abs(contact(split.map(rotated),rotated(start),rotated(end)).length-2)<1e-7);
  const line={id:'walk',start,end};
  const link=crossingEdges([line],1,full,split);
  assert.equal(incomplete(link,true),false);
  assert.equal(incomplete(link),true);
  assert.equal(incomplete(crossingEdges([line],2,full)),true);
  assert.equal(crossingEdges([line],1,missed,undefined,full).edges[0].now.length,0);
});
