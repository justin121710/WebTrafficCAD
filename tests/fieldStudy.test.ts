import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cycleGeometry,dutchCases,dutchPlan} from '../src/dutch';
import {studyVehicles,buildStudy,aerialOptions} from '../src/fieldStudy';
import {auditInput,runAudit} from '../src/clearanceAudit';
import {SimStore} from '../src/simulation/store';
import {incomplete} from '../src/waiting';
import {junctionSpace,addLots} from '../src/junctionSpace';
import {projectError} from '../src/projectCheck';

test('荷式轉角以曲率檢查中心線，退縮較大的漸移段同步加長',()=>{
  for(const base of dutchCases) for(const [speed,bikeRadius] of [[12,6.1],[20,12.2]]) {
    const o={...base.options,bikeRadius,setback:8};
    const c=cycleGeometry(o);
    assert.ok(c.minimum>=speed*0.5 && c.minimum<bikeRadius);
    assert.ok(c.shiftRadius>=12-1e-6 && c.length>17);
    assert.ok(Math.abs(c.outside-c.inside-o.track)<1e-6);
    const paths=dutchPlan(o).filter(e=>e.type==='bicycle_lane').filter(e=>e.points.length===4);
    for (const {points} of paths) {
      assert.ok(Math.hypot(points[3].x-points[2].x,points[3].y-points[2].y)>0);
    }
  }
});

test('全車種空照練習從空白建圖，修整等候區時同步接合十六個行穿線端點',()=>{
  const {doc,items,boundary,trimmed}=buildStudy({o:aerialOptions,vehicleIds:studyVehicles});
  assert.equal(items.filter(e=>e.type==='island'&&e.refuge).length,0);
  assert.equal(trimmed,20);
  assert.equal(projectError({cad:{elements:items}}),'');
  const store=new SimStore();
  store.load(doc);
  const data=auditInput(items,doc,store.getResults());
  assert.equal(data.paths.length,42);
  const settings={gap:0.3,boundary,built:[],radius:0.65};
  const input={data,settings};
  const result=junctionSpace(input);
  assert.equal(result.raw.toFixed(2),'1054.78');
  assert.equal(result.free.toFixed(2),'226.09');
  assert.ok(Math.abs(result.difference)<0.001);
  const picks=result.lots.filter(l=>!l.touches&&l.room&&l.room.diameter>=2.4).map(l=>l.index);
  let i=0;
  const islands=addLots(input,result,picks,()=>String(++i));
  assert.equal(islands.length,8);
  const report=runAudit({...data,elements:items.concat(islands)});
  assert.ok(report.rows.every(r=>r.kind==='clear'&&!incomplete(r.link,true)));
  assert.equal(report.rows.flatMap(r=>r.link?.edges??[]).length,16);
});
