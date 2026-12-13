import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCrossroadTemplate, defaultRoad } from '../src/templates';
import { primitivesBounds } from '../src/markings';
import { besideDrawing, drawingShapes, placeDrawing } from '../src/placement';

test('不同旋轉角度與非對稱路幅並排時，幾何外框間至少留 10 m', () => {
  const original = buildCrossroadTemplate();
  const existing = drawingShapes(placeDrawing(original, { x: -153, y: 51 }, -15));
  const next = buildCrossroadTemplate({ ...defaultRoad, northSouth: { lanes: 4, laneWidth: 3, armLength: 90 } });
  for (const angle of [-135, 0, 30, 90, 180]) {
    const rotated = placeDrawing(next, { x: 0, y: 0 }, angle);
    const center = besideDrawing(existing, rotated);
    const positioned = placeDrawing(rotated, center, 0);
    const distance = primitivesBounds(drawingShapes(positioned)).minX - primitivesBounds(existing).maxX;
    assert.ok(distance >= 10 - 1e-8 && distance < 11);
  }
});

test('旋轉後平移同步更新端點、控制點、箭頭與標題方向，保留來源', () => {
  const source = buildCrossroadTemplate();
  const copy = structuredClone(source);
  const moved = placeDrawing(source, { x: -135.5, y: 20 }, 90);
  assert.deepEqual(source, copy);
  const first = moved[0] as any;
  assert.deepEqual(first.points[0], { x: -135.5, y: 37 });
  assert.deepEqual(first.points, first.cpLeft);
  assert.deepEqual(first.points, first.cpRight);
  moved.forEach((el: any, i) => {
    assert.equal(el.id, source[i].id);
    if (el.type === 'road_arrow' || el.type === 'text') {
      assert.equal(el.angle, ((source[i] as any).angle ?? 0) + Math.PI / 2);
    }
  });
});

test('沒有可見幾何時預設置於原點', () => {
  assert.deepEqual(besideDrawing([], buildCrossroadTemplate()), { x: 0, y: 0 });
});
