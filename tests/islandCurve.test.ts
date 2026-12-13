import {test} from 'node:test';
import assert from 'node:assert/strict';
import {capsule,rollInside} from '../src/islandCurve';
import {areaOf,boundaryError,findRefuges} from '../src/refuge';
import {dist,pointInPolygon,distanceToPolygonEdges} from '../src/simulation/geom';
import {outlineCsv} from '../src/refugeDesign';
import {dutchPlan,dutchCases,blockFrame} from '../src/dutch';
import {junctionExample} from '../src/designExample';
import {auditInput,runAudit} from '../src/clearanceAudit';
import {SimStore} from '../src/simulation/store';
import type {Point2D as Pt} from '../src/types';

function maxTurn(points:Pt[]) {
  return Math.max(...points.map((p,i)=>{
    const a=points[(i+points.length-1)%points.length],b=points[(i+1)%points.length];
    const cosine=((p.x-a.x)*(b.x-p.x)+(p.y-a.y)*(b.y-p.y))/(dist(p,a)*dist(b,p));
    return Math.acos(Math.max(-1,Math.min(1,cosine)))*180/Math.PI;
  }));
}
test('中央島頭的拱端與直邊相切，橫向、縱向及等長等寬皆無切角或重複點',()=>{
  for(const [w,h] of [[4.3,2.5],[2.5,4.3],[2,2],[8,1],[2,2.0001]]) {
    const form=capsule(0,w,0,h);
    const r=Math.min(w,h)/2;
    assert.ok(Math.abs(areaOf(form)-(Math.PI*r*r+2*r*Math.abs(w-h)))<0.01);
    assert.equal(boundaryError(form),'');
    assert.ok(maxTurn(form)<6);
  }
});

test('滾圓遇狹窄處縮小半徑，不超出大地座標邊界',()=>{
  const mask=[{x:300000,y:2400000},{x:300006,y:2400000},{x:300006,y:2400001},{x:300000,y:2400001}];
  const result=rollInside(mask,1.5)!;
  assert.equal(result.radius,0.375);
  assert.ok(result.points.every(p=>pointInPolygon(p,mask)));
  assert.ok(maxTurn(result.points)<10);
});

test('由原始輪廓、儲存的軌跡和參數逐點復算六座島，實際靠車流側隨掃掠變化',()=>{
  const {doc}=junctionExample(),st=new SimStore();
  st.load(JSON.parse(JSON.stringify(doc)));
  const options=dutchCases[0].options;
  const input=auditInput(dutchPlan({...options,setback:6.5},blockFrame(options)),doc,st.getResults());
  const rows=runAudit(input).rows.filter(r=>r.proposal?.element.type==='island');
  assert.equal(rows.length,6);
  for(const row of rows) {
    const island=row.proposal!.element;
    assert.ok(island.type==='island' && island.refuge?.boundary);
    const {boundary,clearance,radius}=island.refuge;
    const hulls=input.paths.flatMap(p=>p.hulls.map(h=>h.pts));
    const result=findRefuges({boundary,clearance,hulls,radius,rolling:true});
    assert.equal(result.candidates.length,1);
    const curve=result.candidates[0];
    assert.deepEqual(curve.points,island.points);
    assert.ok(curve.points.every(p=>pointInPolygon(p,boundary) || distanceToPolygonEdges(p,boundary)<1e-7));
    assert.ok(curve.points.length>60);
    assert.ok(maxTurn(curve.points)<12);
    assert.ok(row.proposal!.minimum!>=clearance-1e-8);
    const raw=findRefuges({boundary,clearance,hulls}).candidates[0];
    assert.ok(curve.area<raw.area);
    const csv=outlineCsv(island);
    assert.equal(csv.match(/^重算輪廓,/gm)?.length,curve.points.length);
    assert.ok(csv.includes('rolling-v1'));
  }
});
