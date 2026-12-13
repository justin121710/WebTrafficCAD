import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roadEnds, connectRoad, joinDrawing } from '../src/roadConnection';
import { buildCrossroadTemplate, defaultRoad } from '../src/templates';
import { placeDrawing } from '../src/placement';
import type { LineElement } from '../src/types';

test('銜接後中心線、車道線與邊線各為連續單一物件，保留原 ID 與樣式', () => {
  const drawing = buildCrossroadTemplate();
  drawing[1].lineWidth = 0.15;
  const snapshot = structuredClone(drawing);
  const ends = roadEnds(drawing);
  assert.equal(ends.length, 4);
  const connection = connectRoad(ends[0], buildCrossroadTemplate(), 50)!;
  assert.deepEqual(connection.center, { x: 139, y: 0 });
  const result = joinDrawing(drawing, connection.plan);
  assert.equal(result.length, 77);
  assert.equal(new Set(result.map(el => el.id)).size, 77);
  assert.equal(roadEnds(result).length, 6);
  assert.equal(result[1].lineWidth, 0.15);
  for (const [i, limit] of [122, 125.5, 122, 130.5, 130.5].entries()) {
    const line = result[i] as LineElement;
    assert.equal(line.id, drawing[i].id);
    assert.deepEqual(line.points![1], { x: limit, y: line.points![0].y });
    assert.deepEqual(line.cpLeft, line.points);
    assert.deepEqual(line.cpRight, line.points);
  }
  assert.deepEqual(drawing, snapshot);
  assert.deepEqual(result.slice(5, 41), drawing.slice(5));
});

test('旋轉、平移與非對稱路口的四個方向都能延伸，接續路段保持共線', () => {
  for (const lanes of [1, 3, 6]) {
    const northSouth = { lanes, laneWidth: 3.2, armLength: 62 };
    const rotated = placeDrawing(buildCrossroadTemplate({ ...defaultRoad, northSouth }), { x: -70.2, y: 120 }, 32);
    const ends = roadEnds(rotated);
    assert.equal(ends.length, 4);
    ends.forEach((end, i) => {
      const template = buildCrossroadTemplate(i % 2 ? northSouth : defaultRoad);
      const joined = connectRoad(end, template, 0)!;
      assert.ok(joined);
      for (const old of end.lines) {
        const line = joined.plan.find(el => el.id === old.id) as LineElement;
        const [a, b] = line.points!;
        const { x, y } = end.direction;
        assert.ok(Math.abs((b.y - a.y) * x - (b.x - a.x) * y) < 1e-7);
      }
      assert.equal(roadEnds(joinDrawing(rotated, joined.plan)).length, 6);
    });
  }
});

test('跳過彎曲、不對稱、缺線及重疊端點，拒絕不相容的路幅與距離', () => {
  const drawing = buildCrossroadTemplate();
  const [east] = roadEnds(drawing);
  for (const gap of [-1, NaN, Infinity, 1001]) assert.equal(connectRoad(east, buildCrossroadTemplate(), gap), null);
  for (const change of [{ lanes: 3 }, { laneWidth: 3.25 }]) {
    assert.equal(connectRoad(east, buildCrossroadTemplate({ ...defaultRoad, ...change }), 0), null);
  }
  assert.equal(roadEnds(drawing.filter((_, i) => i !== 1)).length, 3);
  assert.equal(roadEnds([...drawing, ...placeDrawing(buildCrossroadTemplate(), { x: 89, y: 0 }, 0)]).length, 6);
  const line = drawing[1] as LineElement;
  line.cpRight![0].y += 1;
  assert.equal(roadEnds(drawing).length, 3);
  line.cpRight![0].y -= 1;
  for (const points of [line.points!, line.cpRight!, line.cpLeft!]) points.forEach(p => p.y += 0.25);
  assert.equal(roadEnds(drawing).length, 3);
});
