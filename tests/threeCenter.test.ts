import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCorner, cornerReport, defaultCorner, placementFromPoints, radians } from '../src/threeCenter';
import { generateChannelizingIsland, solveThreeCenteredCurve } from '../src/geometry';
import { exportElementsToDXF } from '../src/dxf';
import { dist, dot, sub, dir, unit } from '../src/simulation/geom';
import { buildCrossroadTemplate, defaultRoad } from '../src/templates';
import { roadEnds, connectRoad } from '../src/roadConnection';
import { placeDrawing } from '../src/placement';

const placement = { pi: { x: 0, y: 0 }, heading: 0, turn: 90, left: false };
const near = (a: number, b: number, eps = 1e-7) => assert.ok(Math.abs(a - b) < eps, a + ' ≠ ' + b);

test('直角右轉 30/10/30 三心曲線的切距、偏距及弧長符合解析解', () => {
  const curve = solveThreeCenteredCurve({ x: -10, y: 0 }, placement.pi, { x: 0, y: -5 }, 10)!;
  assert.equal(curve.isCcw, false);
  const r = cornerReport(curve);
  const offset = 20 * (1 - Math.cos(Math.PI / 12));
  near(r.offset1, offset);
  near(r.t1, 10 + offset + 20 * Math.sin(Math.PI / 12));
  near(r.t2, r.t1);
  near(r.total, 25 * Math.PI / 3);
  near(r.arcs[1].angle, Math.PI / 3);
  assert.ok(curve.points.every(p => p.x <= 1e-8 && p.y <= 1e-8));
  assert.ok(curve.points.every((p,i) => i === 0 || (p.x >= curve.points[i-1].x && p.y <= curve.points[i-1].y)));
  const island = generateChannelizingIsland(curve, 3);
  assert.ok(island.every(p => p.x <= -3 + 1e-8 && p.y <= -3 + 1e-8));
  assert.deepEqual(generateChannelizingIsland(curve, 10), []);
});

test('左右轉、斜交、大座標與非對稱半徑都保持圓弧相切、切線垂直及角度閉合', () => {
  for (const heading of [0, -125, 76, 270]) for (const left of [false, true]) for (const turn of [32, 73, 90, 111, 168]) {
    const p = { pi: { x: 255000, y: 2587000 }, heading, left, turn };
    const c = buildCorner('a', p, { R1: 36, R2: 9, R3: 20, angle1: 10, angle3: 13 })!;
    const r = cornerReport(c);
    assert.equal(r.left, left);
    near(r.turn, turn);
    near(r.total, (36 * 10 + 9 * (turn - 23) + 20 * 13) * radians);
    near(dot(sub(c.T1,c.O1), dir(heading * radians)), 0);
    near(dot(sub(c.T2,c.O3), dir((heading + (left ? turn : -turn)) * radians)), 0);
    for (const [i,a] of r.arcs.entries()) {
      near(dist(a.start, a.center), a.r);
      near(dist(a.end, a.center), a.r);
      if (i) near(dist(unit(sub(a.start,a.center)), unit(sub(a.start,r.arcs[i-1].center))), 0);
    }
  }
});

test('無效轉角、重複點、共線、半徑與負主弧都不產生圖形', () => {
  for (const turn of [NaN, 0, 10, 30, 180]) assert.equal(buildCorner('', { ...placement, turn }, defaultCorner), null);
  for (const change of [{ R2: 0 }, { R1: 9 }, { R3: Infinity }, { angle1: NaN }, { angle3: -2 }]) {
    assert.equal(buildCorner('', placement, { ...defaultCorner, ...change }), null);
  }
  const p = placement.pi;
  assert.equal(buildCorner('', placementFromPoints(p, p, { x: 0, y: 2 }), defaultCorner), null);
  assert.equal(solveThreeCenteredCurve({ x: -1, y: 0 }, p, { x: 1, y: 0 }, 5), null);
});

test('四角依進出切距接到八條邊線，行穿線退後，端點仍可銜接，路段太短不建立', () => {
  const options = { ...defaultRoad, northSouth: { ...defaultRoad, lanes: 3 }, corner: { ...defaultCorner, R3: 45 } };
  const plan = buildCrossroadTemplate(options);
  const curves = plan.filter(el => el.type === 'three_center_curve');
  assert.equal(curves.length, 4);
  const endpoints = plan.flatMap(el => el.type === 'white_solid' ? [el.points![0]] : []);
  for (const c of curves) for (const t of [c.T1, c.T2]) assert.equal(endpoints.filter(p => dist(p,t) < 1e-7).length, 1);
  const { t1, t2 } = cornerReport(curves[0]);
  const first = plan.find(el => el.type === 'crosswalk')!;
  near(first.pA1.x, 10.5 + Math.max(t1, t2) + 0.5);
  assert.equal(roadEnds(plan).length, 4);
  assert.ok(connectRoad(roadEnds(plan)[0], plan, 10));
  assert.throws(() => buildCrossroadTemplate({ ...options, corner: { ...defaultCorner, R1: 110 } }), /空間不足/);
});

test('DXF 保留三個 ARC 實體，旋轉後左右轉都輸出短弧', () => {
  for (const left of [true, false]) {
    const curve = buildCorner('c', { ...placement, left }, defaultCorner)!;
    const dxf = exportElementsToDXF(placeDrawing([curve], { x: 10, y: 20 }, 102));
    const arcs = dxf.split('  0\r\nARC\r\n').slice(1);
    assert.equal(arcs.length, 3);
    arcs.forEach((a,i) => {
      const value = (k: string) => Number(a.split(' ' + k + '\r\n')[1].split('\r\n')[0]);
      near(value('40'), [30, 10, 30][i]);
      near((value('51') - value('50') + 360) % 360, [15,60,15][i]);
    });
  }
});
