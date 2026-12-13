import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaOf, findRefuges } from '../src/refuge';
import { checkClearance } from '../src/simulation/analysis';
import { computeResult } from '../src/simulation/compute';
import { VEHICLE_LIBRARY } from '../src/simulation/vehicles';
import { DEFAULT_DRIVE } from '../src/simulation/model';
import { distanceToPolygonEdges } from '../src/simulation/geom';
import { buildObstacles } from '../src/simulation/obstacles';
import { computeQuantities, layerKeyOf } from '../src/markings';
import { exportElementsToDXF } from '../src/dxf';
import type { IslandElement } from '../src/types';

const box = (x: number, y: number, w: number, h: number) => [{ x,y }, { x:x+w,y }, { x:x+w, y:y+h }, { x,y:y+h }];
const boundary = box(-5,-5,10,10);

test('聯集再裁切，重複軌跡不重扣，橫直掃掠留下四個區域與試放圓', () => {
  const east = box(-10,-1,20,2), north = box(-1,-10,2,20);
  const { candidates, excluded } = findRefuges({ boundary, hulls: [east,north,east], clearance: 0 });
  assert.equal(candidates.length,4);
  assert.equal(areaOf(excluded[0][0]),36);
  for (const c of candidates) {
    assert.equal(c.area,16);
    assert.equal(c.diameter,4);
    assert.ok(c.touchesBoundary);
    assert.equal(distanceToPolygonEdges(c.center,c.points),2);
  }
  const widened = findRefuges({ boundary, hulls: [east,north], clearance: 0.5 });
  assert.ok(widened.candidates.every(c => c.area <= 3.5 * 3.5 && c.area > 11));
});

test('未掃掠、完全覆蓋、內孔、自交、退化與缺漏結果，均不誤建島體', () => {
  const evaluate = (hulls: typeof boundary[], mask = boundary) => findRefuges({ boundary: mask, hulls, clearance: 0 });
  assert.match(evaluate([box(20,20,1,1)]).error!, /沒有交集/);
  assert.equal(evaluate([box(-10,-10,20,20)]).candidates.length,0);
  const hole = evaluate([box(-1,-1,2,2)]);
  assert.equal(hole.holes,1);
  assert.equal(hole.candidates.length,0);
  assert.match(evaluate([], [boundary[0],boundary[2],boundary[1],boundary[3]]).error!, /自交/);
  assert.match(evaluate([], [boundary[0],boundary[0],boundary[1]]).error!, /重複/);
  assert.match(evaluate([]).error!, /缺少/);
  assert.ok(findRefuges({ boundary, hulls: [boundary], clearance: NaN }).error);
});

test('大座標的不規則圈選面積不因平移失真', () => {
  const c = findRefuges({ boundary: [...boundary.slice(0,3),{x:0,y:1},boundary[3]], clearance:0, hulls:[box(-6,-6,12,3)] }).candidates[0];
  assert.equal(c.area,60);
  assert.equal(areaOf(c.points.map(p => ({x:p.x+263000,y:p.y+2555000}))),60);
});

test('三條實際車輛軌跡圍出曲邊庇護島，保持外加淨距，作為實體障礙物並能出圖計量', () => {
  const vehicle = VEHICLE_LIBRARY.find(v => v.id === 'aashto-p')!;
  const tracks = [[[-30,-6],[30,-6]],[[-7,-30],[-7,30]],[[-30,5],[7,5],[7,-30]]];
  const hulls = tracks.flatMap(track => {
    const r = computeResult({ kind:'polyline',nodes:track.map(([x,y]) => ({p:{x,y},R:12,Ls:0})) }, vehicle, DEFAULT_DRIVE, [], 0.3)!;
    assert.equal(r.status,'ok');
    return r.hulls;
  });
  const result = findRefuges({ boundary:box(-11,-10,22,20), clearance:0.3, hulls:hulls.map(h=>h.pts) });
  const c = result.candidates.find(item => !item.touchesBoundary)!;
  assert.ok(c.points.length > 10 && c.area > 60 && c.area < 65);
  const island: IslandElement = { id:'r', type:'island', points:c.points, hasHatching:false, laneWidth:0, designVehicle:'passenger',
    refuge:{clearance:0.3,sources:['直行','轉彎']} };
  const obstacles = buildObstacles([island],{ islandIsHard:false });
  assert.equal(obstacles[0].kind,'hard');
  const check = checkClearance(hulls,obstacles,0.3);
  assert.ok(check.minClearance! >= 0.3 - 1e-8);
  assert.equal(check.conflicts.length,0);
  assert.equal(layerKeyOf(island),'refuge');
  assert.equal(computeQuantities([island])[0].area,c.area);
  assert.ok(exportElementsToDXF([island]).includes('PAVE-REFUGE'));
});

test('島頭圓角向內修剪，保持原始外加淨距與計算面積', () => {
  const input = { boundary, hulls:[box(-10,-1,20,2),box(-1,-10,2,20)], clearance:0, radius:1 };
  const res = findRefuges(input);
  assert.equal(res.candidates.length,4);
  for (const c of res.candidates) {
    assert.ok(Math.abs(c.area - (12 + Math.PI)) < 0.01);
    assert.ok(c.points.every(p => Math.abs(p.x) >= 1 && Math.abs(p.y) >= 1 && Math.max(Math.abs(p.x),Math.abs(p.y)) <= 5));
  }
  assert.ok(findRefuges({ ...input, radius: -1 }).error);
});

test('幾近共線的轉彎及直行掃掠邊界可重算，仍滿足指定淨距', () => {
  const vehicle = VEHICLE_LIBRARY.find(v => v.id === 'aashto-p')!;
  const tracks = [[[-32,-1.75],[32,-1.75]],[[-1.75,32],[-1.75,-32]],[[-32,-5.25],[-5.25,-5.25],[-5.25,-32]]];
  const hulls = tracks.flatMap(track => computeResult({ kind:'polyline',
    nodes:track.map(([x,y]) => ({p:{x,y},R:14,Ls:0})) }, vehicle, DEFAULT_DRIVE, [], 0.3)!.hulls);
  const result = findRefuges({ boundary:box(-22,-22,22,22), clearance:0.3, hulls:hulls.map(h=>h.pts) });
  assert.ok(result.candidates.length > 0);
  for (const c of result.candidates) {
    const island: IslandElement = { id:'test', type:'island', points:c.points, hasHatching:false, laneWidth:0, designVehicle:'passenger',
      refuge:{clearance:0.3,sources:['直行','轉彎']} };
    const check = checkClearance(hulls,buildObstacles([island],{islandIsHard:false}),0.3);
    assert.ok(check.minClearance! >= 0.3 - 1e-8);
  }
});

test('臨界淨距忽略浮點殘差，仍然回報接觸和微小不足', () => {
  const island: IslandElement = { id:'r', type:'island', points:box(0,0,1,1), hasHatching:false, laneWidth:0,
    designVehicle:'passenger', refuge:{clearance:0.3,sources:[]} };
  const obstacles = buildObstacles([island],{ islandIsHard:false });
  const check = (d:number, required=0.3) => checkClearance([{ pts:box(0,1+d,1,1),
    bbox:{minX:0,maxX:1,minY:1+d,maxY:2+d},pose:0,s:0,comp:'body' }], obstacles, required).conflicts;
  assert.equal(check(0.3-1e-14).length,0);
  assert.equal(check(0.3-1e-5)[0]?.severity,'clearance');
  assert.equal(check(0,0)[0]?.severity,'intrusion');
});
