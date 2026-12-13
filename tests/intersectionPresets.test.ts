import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPresets, presetSettings, type IntersectionSettings } from '../src/intersectionPresets';
import { defaultRoad } from '../src/templates';

const settings: IntersectionSettings = {
  customEast: defaultRoad, north: { lanes: 3, laneWidth: 3.2, armLength: 54 }, linked: false,
  options: { arrows: true, title: false, motoBox: false },
  append: true, automatic: false, manual: { x: -345.5, y: 65.25 }, degrees: 22.5, roadId: '', gap: 0,
};
const roundTrip = (s: IntersectionSettings) => readPresets(JSON.parse(JSON.stringify([{ name: '路口', settings: s }])));

test('非對稱路口設定保留手動定位、標線選項與旋轉角度', () => {
  assert.deepEqual(roundTrip(presetSettings(settings, defaultRoad, true))[0].settings, settings);
});

test('空畫布建立的方案再次套用時預設保留既有圖面，忽略停用欄位的無效值', () => {
  const input = { ...settings, linked: true, north: { ...defaultRoad, lanes: NaN },
    append: false, automatic: true, manual: { x: NaN, y: NaN }, gap: NaN, roadId: 'unused' };
  const [item] = roundTrip(presetSettings(input, defaultRoad, false));
  assert.equal(item.settings.append, true);
  assert.equal(item.settings.roadId, '');
  assert.deepEqual(item.settings.north, defaultRoad);
  assert.deepEqual(item.settings.manual, { x: 0, y: 0 });
  assert.equal(presetSettings(input, defaultRoad, true).append, false);
});

test('儲存銜接方案時使用原路段的實際尺寸，保留端點及加長距離', () => {
  const input = { ...settings, roadId: 'east', gap: 50.5, degrees: NaN };
  const east = { lanes: 4, laneWidth: 3.25, armLength: 40 };
  const [item] = roundTrip(presetSettings(input, east, true));
  assert.deepEqual(item.settings.customEast, east);
  assert.equal(item.settings.degrees, 0);
  assert.equal(item.settings.roadId, 'east');
  assert.equal(item.settings.gap, 50.5);
  assert.equal(item.settings.automatic, true);
});

test('相容舊專案，忽略損壞、空白及同名方案，保留其餘有效方案', () => {
  assert.deepEqual(readPresets(undefined), []);
  assert.deepEqual(readPresets({}), []);
  const malformed = [{ manual: { x: null, y: 0 } }, { degrees: Infinity }, { gap: -1 },
    { customEast: { ...defaultRoad, laneWidth: '3.5' } }, { north: { ...defaultRoad, lanes: 7 } },
    { linked: 'false' }, { options: {} }, { roadId: 0 }];
  const items = readPresets([null, {}, { name: '  ', settings },
    ...malformed.map((patch, i) => ({ name: String(i), settings: { ...settings, ...patch } })),
    { name: ' A ', settings }, { name: 'A', settings }, { name: 'B', settings }]);
  assert.deepEqual(items.map(p => p.name), ['A', 'B']);
});
