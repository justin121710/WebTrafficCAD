import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCrossroadTemplate, defaultRoad } from '../src/templates';
import { placeDrawing } from '../src/placement';
import { computeQuantities, layerKeyOf } from '../src/markings';
import { connectRoad, joinDrawing, roadEnds } from '../src/roadConnection';
import { amountText, compareQuantities, comparisonCsv, updateQuantities } from '../src/quantityComparison';
import type { CadElement } from '../src/types';

test('標線數量在大座標平移與旋轉後維持相同', () => {
  const original = buildCrossroadTemplate();
  const expected = computeQuantities(original);
  for (const degrees of [0, 23, 127, -45]) {
    const moved = placeDrawing(original, { x: 9900000, y: -9800000 }, degrees);
    const actual = computeQuantities(moved);
    for (const row of compareQuantities(expected, actual).rows) {
      assert.ok(Math.abs(row.delta.area) < 1e-5, row.key);
      assert.ok(Math.abs(row.delta.length) < 1e-5, row.key);
    }
  }
});

test('銜接預估扣除被延伸的原標線，與完整計量結果相同，包含隱藏圖層的情境', () => {
  const original = buildCrossroadTemplate();
  const end = roadEnds(original)[1];
  for (const hidden of ['', 'white_dashed', 'crosswalk']) {
    const measure = (items: CadElement[]) => computeQuantities(items.filter(el => layerKeyOf(el) !== hidden));
    for (const gap of [0, 12.5, 111]) {
      const { plan } = connectRoad(end, buildCrossroadTemplate(), gap)!;
      const projected = updateQuantities(measure(original), measure(end.lines), measure(plan));
      const actual = measure(joinDrawing(original, plan));
      for (const row of compareQuantities(projected, actual).rows) {
        assert.equal(row.delta.count, 0);
        assert.equal(amountText(row.delta.length, true), '0.00');
        assert.equal(amountText(row.delta.area, true), '0.00');
      }
    }
  }
});

test('比較表保留移除項、負增減和合計，CSV 可用 Excel 開啟', () => {
  const original = computeQuantities(buildCrossroadTemplate());
  const revised = computeQuantities(buildCrossroadTemplate({ ...defaultRoad, motoBox: false, arrows: false }));
  const comparison = compareQuantities(original, revised);
  const arrows = comparison.rows.find(row => row.key === 'road_arrow')!;
  assert.equal(arrows.delta.count, -8);
  assert.equal(arrows.after.area, 0);
  assert.equal(comparison.total.delta.count, -12);
  const csv = comparisonCsv(comparison, '方案 A');
  assert.ok(csv.startsWith('\ufeff項目,方案 A物件數'));
  assert.ok(csv.includes('指向線,8,0.00,20.01,0,0.00,0.00,-8,0.00,-20.01'));
  assert.equal(csv.split('\r\n').at(-1)!.split(',').length, 10);
  assert.equal(amountText(-0.000001, true), '0.00');
});

test('獨立新增的方案數量不改動比較基準', () => {
  const baseline = computeQuantities(buildCrossroadTemplate());
  const snapshot = structuredClone(baseline);
  const rows = updateQuantities(baseline, [], baseline);
  assert.deepEqual(baseline, snapshot);
  const data = compareQuantities(baseline, rows);
  assert.equal(data.total.after.count, 80);
  assert.equal(amountText(data.total.delta.area, true), '+225.17');
});
