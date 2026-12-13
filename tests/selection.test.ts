import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCrossroadTemplate } from '../src/templates';
import { filterSelection, flipMarkings, groupByType, updateSelection } from '../src/selection';
import type { CadElement, RoadTextElement } from '../src/types';

test('快速選取區分各方向箭頭，保留圖面順序，排除已隱藏的物件', () => {
  const items = buildCrossroadTemplate();
  const groups = groupByType(items);
  assert.equal(groups.filter(g => g.code === 'MARK-ARROW').length, 2);
  const ids = new Set(items.filter(el => el.type === 'road_arrow').map(el => el.id));
  const keys = new Set(['road_arrow-straight_left', 'stop_line']);
  assert.equal(filterSelection(items, ids, keys, 'replace').length, 8);
  assert.equal(filterSelection(items, ids, keys, 'add').length, 12);
  assert.equal(filterSelection(items, ids, keys, 'subtract').length, 4);
  assert.deepEqual(filterSelection(items, ids, keys, 'intersect'), items.filter(el => el.type === 'road_arrow' && el.arrowType === 'straight_left'));
  assert.equal(filterSelection(items.filter(e => !ids.has(e.id)), ids, keys, 'add').length, 4);
});

test('批次變更線種只影響原本同類的選取物件，維持各自端點', () => {
  const items = buildCrossroadTemplate();
  const first = items.find(el => el.type === 'white_solid')!;
  const ids = new Set(items.slice(0, 10).map(e => e.id));
  const result = updateSelection(items, ids, first, { ...first, type: 'red_solid' } as CadElement);
  assert.equal(result.filter(el => el.type === 'red_solid').length, 2);
  result.forEach((el, i) => {
    if (el.type === 'red_solid') assert.deepEqual(el, { ...items[i], type: 'red_solid' });
    else assert.equal(el, items[i]);
  });
});

test('批次反向保持各組標字位置與朝向差異，兩次反向回到原處', () => {
  const labels: RoadTextElement[] = [0, Math.PI / 2].map((angle, i) => ({
    type: 'road_text', id: String(i), p: { x: 10 * i, y: i }, text: '慢行', charHeight: 2.5, angle,
  }));
  const flipped = flipMarkings(labels, 'road_text') as RoadTextElement[];
  assert.equal(flipped[0].p.x, 3.1);
  assert.equal(flipped[1].p.y, 4.1);
  const restored = flipMarkings(flipped, 'road_text') as RoadTextElement[];
  restored.forEach((el, i) => {
    assert.ok(Math.hypot(el.p.x - labels[i].p.x, el.p.y - labels[i].p.y) < 1e-9);
    assert.ok(Math.abs(el.angle - labels[i].angle) < 1e-9);
  });
  const edited = updateSelection(labels, new Set(['0', '1']), labels[0], flipped[0]) as RoadTextElement[];
  assert.deepEqual(edited[1].p, labels[1].p);
});
