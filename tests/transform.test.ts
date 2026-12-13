import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstRepeatedCopy, transformSelection } from '../src/transform';
import type { AngularDimensionElement, IslandElement, TextElement } from '../src/types';

const pivot = { x: 1, y: 2 };
const step = { pivot, dx: 3, dy: -1, degrees: 90, copies: 0 };
const text: TextElement = { type: 'text', id: 'text', p: { x: 4, y: 2 }, text: '東', fontSize: 1 };

test('自訂中心先旋轉再位移，角度標註的兩個端點跟隨中心', () => {
  const input: AngularDimensionElement = { type: 'angular_dimension', id: 'dim', center: pivot,
    pStart1: { x: 2, y: 2 }, pStart2: { x: 1, y: 5 }, angleDeg: 90 };
  const result = transformSelection([input], step)[0] as AngularDimensionElement;
  assert.deepEqual(result.center, { x: 4, y: 1 });
  assert.deepEqual(result.pStart1, { x: 4, y: 2 });
  assert.deepEqual(result.pStart2, { x: 1, y: 1 });
  assert.equal(result.id, input.id);
  assert.equal(result.angleDeg, 90);
  assert.deepEqual(input.pStart1, { x: 2, y: 2 });
});

test('每份沿世界軸累加位移與角度，原物件保持不變', () => {
  const result = transformSelection([text], { ...step, copies: 3 }) as TextElement[];
  assert.deepEqual(result.map(el => el.p), [{ x: 4, y: 4 }, { x: 4, y: 0 }, { x: 10, y: -4 }]);
  assert.equal(result[1].angle, Math.PI);
  assert.equal(new Set([text, ...result].map(el => el.id)).size, 4);
  assert.deepEqual(text.p, { x: 4, y: 2 });
});

test('旋轉槽化線同步調整斜紋，副本不再連回原曲線', () => {
  const island: IslandElement = { id: 'island', type: 'island', points: [pivot, text.p, { x: 3, y: 4 }],
    hasHatching: true, outerCurveId: 'curve', designVehicle: 'passenger', laneWidth: 3.5 };
  const result = transformSelection([island], { ...step, copies: 1 })[0] as IslandElement;
  assert.equal(result.hatchAngle, 135);
  assert.equal(result.outerCurveId, undefined);
  assert.equal(island.outerCurveId, 'curve');
});

test('拒絕無效參數並找出第一個回到原位的旋轉副本', () => {
  for (const copies of [-1, 1.5, 101, NaN]) assert.deepEqual(transformSelection([text], { ...step, copies }), []);
  assert.deepEqual(transformSelection([text], { ...step, dx: Infinity }), []);
  assert.equal(firstRepeatedCopy(90, 3), undefined);
  assert.equal(firstRepeatedCopy(-90, 5), 4);
  assert.equal(firstRepeatedCopy(360 / 7, 7), 7);
});
