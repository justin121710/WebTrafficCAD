import {test} from 'node:test';
import assert from 'node:assert/strict';
import {streetDifference,frontagePoints,readStreetBrief,reservedSurfaces,type WalkInput} from '../src/street';
import {streetExample} from '../src/designExample';
import {SimStore} from '../src/simulation/store';
import {exportableEntries} from '../src/simulation/exportPrims';
import {areaOf} from '../src/refuge';

const box=(x:number,y:number,X:number,Y:number)=>[{x,y},{x:X,y},{x:X,y:Y},{x,y:Y}];
const base:WalkInput={line:[{x:0,y:0},{x:20,y:0}],side:1,depth:10,clearance:0,hulls:[box(-1,6,21,8)],reserved:[]};

test('沿線延伸扣除掃掠，背側孤立區域不算人行道，增大淨距只會縮小鋪面',()=>{
  const a=streetDifference(base);
  assert.equal(a.kept.length,1);
  assert.equal(a.detached,1);
  assert.equal(a.kept[0].contact,20);
  assert.equal(a.kept[0].area,120);
  const b=streetDifference({...base,clearance:1});
  assert.ok(b.kept[0].area<=100 && b.kept[0].area>99);
  const reversed=streetDifference({...base,side:-1,line:[...base.line].reverse()});
  assert.deepEqual(a.kept,reversed.kept);
  assert.equal(streetDifference({...base,side:-1}).kept[0].area,200);
});

test('排除整條行穿帶而非僅排除白色條紋，切斷後保留兩個相接區域',()=>{
  const reserved=reservedSurfaces([{type:'crosswalk',id:'x',pA1:{x:4,y:0},pA2:{x:4,y:10},
    pB1:{x:7,y:0},pB2:{x:7,y:10},stripeGap:0.4,stripeWidth:0.4}]);
  const r=streetDifference({...base,reserved});
  assert.deepEqual(r.kept.map(x=>x.area),[78,24]);
  assert.equal(r.occupied.reduce((n,[p])=>n+areaOf(p),0),24);
  assert.equal(streetDifference({...base,reserved:[box(-1,-1,21,10)]}).kept.length,0);
});

test('拒絕單點接觸、帶孔、折返、空軌跡與無效輸入',()=>{
  const tangent=streetDifference({...base,hulls:[[{x:0,y:0},{x:20,y:0},{x:20,y:8},{x:0,y:1}]]});
  assert.equal(tangent.kept.length,0);
  const point=streetDifference({...base,hulls:[[{x:0,y:0},{x:20,y:0},{x:20,y:9}]]});
  assert.equal(point.kept.length,0);
  assert.equal(streetDifference({...base,hulls:[box(2,2,4,4)]}).holes,1);
  for (const patch of [{depth:NaN},{depth:0},{clearance:-1},{line:[...base.line,{x:0,y:0}]},{hulls:[]}])
    assert.ok(streetDifference({...base,...patch}).error);
  assert.deepEqual(readStreetBrief({role:7,notes:32 as any}),{role:0,notes:''});
});

test('街角教學案例使用三組實際模擬結果，完整貼合兩段建築線',()=>{
  const {doc,line}=streetExample(),store=new SimStore();
  store.load(doc);
  const entries=exportableEntries(store);
  const r=streetDifference({...base,line:frontagePoints(line),depth:9,clearance:0.3,hulls:entries.flatMap(e=>e.result.hulls.map(h=>h.pts))});
  assert.ok(!r.error,r.error);
  assert.equal(r.kept.length,1);
  assert.equal(r.kept[0].contact,34);
  assert.equal(r.kept[0].area.toFixed(2),'190.73');
});
