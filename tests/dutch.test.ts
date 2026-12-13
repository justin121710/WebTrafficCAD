import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as clipping from 'polygon-clipping';
import {dutchPlan,dutchCases,dutchError,dutchMetrics} from '../src/dutch';
import {areaOf,boundaryError} from '../src/refuge';
import {projectError} from '../src/projectCheck';
import {buildObstacles} from '../src/simulation/obstacles';
import {computeQuantities,getElementPrimitives} from '../src/markings';
import {reservedSurfaces} from '../src/street';
import {bboxOf,bboxOverlap} from '../src/simulation/geom';
import type {Point2D as Pt} from '../src/types';

const pc=(clipping as typeof clipping & {default?:typeof clipping}).default ?? clipping;
const ring=(pts:Pt[])=>[pts.map((p):clipping.Pair=>[p.x,p.y])];
const main=dutchCases[0].options;
const tight=dutchCases[1].options;

test('兩種範本與極端尺寸保留曲線、自行車、中央島、等候區及行穿帶各自面積，不互相侵占',()=>{
  for (const o of [main,tight,{...main,north:3,east:2,track:4,setback:8,radius:10,bikeRadius:8,median:1},
    {...tight,track:1.5,bikeRadius:2,setback:2,radius:2,walk:6,left:[false,true,false,false]}]) {
    const items=dutchPlan(o);
    assert.equal(projectError({cad:{elements:items}}),'');
    const islands=items.filter(el=>el.type==='island' && el.refuge);
    const pads=items.filter(el=>el.type==='Sidewalk');
    const obstacles=buildObstacles(items,{islandIsHard:false}).filter(x=>x.kind==='hard');
    assert.equal(obstacles.length,pads.length+islands.length+4);
    const rows=computeQuantities(items);
    assert.equal(rows.find(x=>x.key==='Sidewalk')?.count,8);
    assert.equal(rows.find(x=>x.key==='medianLanding')?.count??0,dutchMetrics(o).medians);
    assert.equal(rows.find(x=>x.key==='refuge')?.count,4+dutchMetrics(o).medians);
    const reserved=reservedSurfaces(items);
    for (const [i,a] of reserved.entries()) {
      assert.ok(areaOf(a)>0);
      for (const [j,b] of reserved.slice(i+1).entries()){
        if (!bboxOverlap(bboxOf(a),bboxOf(b))) continue;
        const intersections=pc.intersection(ring(a),ring(b));
        assert.ok(intersections.every(([p])=>areaOf(p.map(([x,y])=>({x,y})))<1e-6),'overlap '+i+' '+(i+j+1));
      }
    }
    for (const el of islands) if(el.type==='island') assert.equal(boundaryError(el.points),'');
  }
});

test('四段轉彎有相切控制點、起終點接上路段，銜接面與內緣共邊',()=>{
  const tracks=dutchPlan(main).filter(el=>el.type==='bicycle_lane');
  const turns=tracks.filter(t=>t.points.length===2 && t.cpRight[0]!==t.points[0]);
  assert.equal(turns.length,4);
  for (const turn of turns) {
    const [a,b]=turn.points,c=turn.cpRight[0],d=turn.cpLeft[1];
    assert.ok(Math.abs((c.x-a.x)*(b.x-d.x)+(c.y-a.y)*(b.y-d.y))<1e-8);
    for (const p of [a,b]) assert.ok(tracks.some(t=>t.points.length===4 && Math.hypot(p.x-t.points[0].x,p.y-t.points[0].y)<1e-8));
    const pr=getElementPrimitives(turn)[0];
    assert.ok(pr.kind==='poly' && tracks.some(t=>t.junction && t.points.some(p=>p.x===pr.pts.at(-20)!.x && p.y===pr.pts.at(-20)!.y)));
  }
});

test('左轉附加車道不占用直行車道，左轉開口只影響指定進口，儲車長與漸變長獨立',()=>{
  const o={...main,left:[true,false,false,false],storage:30,taper:25};
  const {rows}=dutchMetrics(o);
  assert.equal(rows[0].carriageway,11.7);
  assert.equal(rows[0].singleStage,6.1);
  assert.equal(rows[2].singleStage,3.1);
  assert.equal(rows[2].island,5.5);
  assert.equal(rows[2].m,rows[0].m);
  const items=dutchPlan(o);
  const taper=items.find(e=>e.type==='island' && e.hasHatching);
  const stop=items.find(e=>e.type==='stop_line');
  assert.ok(taper?.type==='island' && stop?.type==='stop_line');
  assert.ok(Math.abs(taper.points[1].x-taper.points[0].x-25)<1e-9);
  assert.ok(Math.abs(taper.points[0].x-stop.points![0].x-30)<1e-9);
  assert.equal(items.filter(e=>e.type==='road_arrow' && e.arrowType==='left').length,1);
});

test('拒絕穿越帶與建築線衝突、島頭不足、無效數值與分數車道',()=>{
  for (const patch of [{frontage:0.5},{bikeRadius:2},{radius:12,setback:2},{left:[true]},{storage:NaN},{median:0.2},{east:1.5}]) {
    assert.ok(dutchError({...main,...patch}));
    assert.throws(()=>dutchPlan({...main,...patch}),RangeError);
  }
});
