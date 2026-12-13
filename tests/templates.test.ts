import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCrossroadTemplate, defaultRoad } from '../src/templates';
import { getMotoBoxCorners } from '../src/markings';

test('非對稱路口依相交道路退縮，出口虛線不進入行穿線', () => {
  const plan = buildCrossroadTemplate({
    ...defaultRoad, northSouth: { lanes: 3, laneWidth: 3, armLength: 50 },
  });
  const ofType = (type: string) => plan.filter(el => el.type === type) as any[];
  assert.equal(plan.length, 47);
  assert.equal(new Set(plan.map(el => el.id)).size, plan.length);
  for (let k = 0; k < 4; k++) {
    const axis = k % 2 ? 'y' : 'x';
    const edge = k % 2 ? 8.5 : 10.5;
    const crossing = ofType('crosswalk')[k];
    const stop = ofType('stop_line')[k];
    const box = getMotoBoxCorners(ofType('moto_box')[k]);
    assert.equal(Math.abs(crossing.pA1[axis]), edge + 0.5);
    assert.equal(Math.abs(crossing.pB1[axis]), edge + 4.5);
    assert.equal(Math.abs(box[0][axis]), edge + 5.5);
    assert.equal(Math.abs(box[2][axis]), Math.abs(stop.points[0][axis]));
    assert.equal(Math.abs(ofType('yellow_double')[k].points[1][axis]), edge + (k % 2 ? 50 : 36));
  }
  for (const { points: [a, b] } of ofType('white_dashed')) {
    if (Math.abs(b.x) > Math.abs(b.y)) assert.ok(Math.abs(a.x) > 15);
    else assert.ok(Math.abs(a.y) > 13);
  }
});

test('不建立機車停等區時停止線前移，保留 1 m 間隔', () => {
  const plan = buildCrossroadTemplate({ ...defaultRoad, motoBox: false, arrows: false, title: false });
  assert.ok(!plan.some(el => ['moto_box', 'road_arrow', 'text'].includes(el.type)));
  const stop = plan.find(el => el.type === 'stop_line') as any;
  assert.equal(stop.points[0].x, 14);
});

test('範本拒絕無效尺寸與非整數車道數', () => {
  for (const change of [{ lanes: 1.5 }, { lanes: 0 }, { laneWidth: NaN }, { armLength: 10 }, { armLength: Infinity }]) {
    assert.throws(() => buildCrossroadTemplate({ ...defaultRoad, northSouth: { ...defaultRoad, ...change } }), RangeError);
  }
});
