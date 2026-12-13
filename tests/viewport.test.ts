import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjustView, fitZoom, viewGesture } from '../src/viewport';

const view = { zoom: 10, panX: 80, panY: -50 };

test('以游標縮放到上下限時，游標下的世界座標保持不變', () => {
  const pointer = { x: -20, y: 30 };
  for (const [scale, expected] of [[0.001, 0.02], [2, 20], [30, 220]]) {
    const next = adjustView(view, pointer, pointer, scale);
    assert.equal(next.zoom, expected);
    assert.ok(Math.abs((pointer.x - next.panX) / next.zoom + 10) < 1e-9);
    assert.ok(Math.abs((pointer.y - next.panY) / next.zoom - 8) < 1e-9);
  }
});

test('單指平移與雙指縮放會跟隨指位中心，指數改變不跳動', () => {
  const a = { x: -10, y: 0 }, b = { x: 10, y: 0 };
  const c = { x: 0, y: 20 }, d = { x: 40, y: 20 };
  assert.deepEqual(viewGesture(view, [a], [d]), { zoom: 10, panX: 130, panY: -30 });
  assert.deepEqual(viewGesture(view, [a, b], [c, d]), { zoom: 20, panX: 180, panY: -80 });
  assert.equal(viewGesture(view, [a], [c, d]), view);
  assert.equal(viewGesture(view, [], []), view);
  assert.deepEqual(viewGesture(view, [a, a], [a, a]), view);
});

test('全圖縮放在直立和橫向窄畫布可容納長路段，單點也維持有效倍率', () => {
  assert.equal(fitZoom(320, 640, 640, 640), 0.4);
  assert.equal(fitZoom(844, 300, 800, 1200), 0.2);
  assert.equal(fitZoom(1200, 800, 0, 0), 220);
});
