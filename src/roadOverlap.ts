import * as clipping from 'polygon-clipping';
import { LAYERS, Primitive } from './markings';
import type { RoadOptions } from './templates';
import type { Point2D } from './types';

const pc = (clipping as typeof clipping & { default?: typeof clipping }).default ?? clipping;
const checkedLayers = new Set(Object.values(LAYERS)
  .map(layer => layer.name).filter(name => /^(MARK-|PAVE-)/.test(name)));
const tolerance = 1e-6;

type Rect = { left: number; right: number; bottom: number; top: number };

// 在路口的局部座標系內裁切，避免將旋轉後外接框中的空白誤認為道路。
function clipSegment(a: Point2D, b: Point2D, rect: Rect): Point2D[] | null {
  let start = 0, end = 1;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [origin, delta, low, high] of [
    [a.x, dx, rect.left, rect.right], [a.y, dy, rect.bottom, rect.top],
  ]) {
    if (Math.abs(delta) < tolerance) {
      if (origin <= low + tolerance || origin >= high - tolerance) return null;
      continue;
    }
    const t1 = (low - origin) / delta, t2 = (high - origin) / delta;
    start = Math.max(start, Math.min(t1, t2));
    end = Math.min(end, Math.max(t1, t2));
  }
  if ((end - start) * Math.hypot(dx, dy) <= tolerance) return null;
  return [start, end].map(t => ({ x: a.x + t * dx, y: a.y + t * dy }));
}

/** 以線的中心路徑和面狀標線檢查新路幅，既有虛線的空檔亦視為車道的一部分。 */
export function roadOverlap(existing: Primitive[], east: RoadOptions, north: RoadOptions,
  center: Point2D, degrees: number, extension = 0): Primitive[] {
  const angle = degrees * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
  const local = (p: Point2D) => ({
    x: (p.x - center.x) * c + (p.y - center.y) * s,
    y: (p.y - center.y) * c - (p.x - center.x) * s,
  });
  const world = (p: Point2D) => ({
    x: center.x + p.x * c - p.y * s,
    y: center.y + p.x * s + p.y * c,
  });
  const h = east.lanes * east.laneWidth, w = north.lanes * north.laneWidth;
  const x = w + 1.5 + east.armLength, y = h + 1.5 + north.armLength;
  // 銜接時只檢查自既有端點起的新增部分。
  const rectangles = [
    { left: -x - extension, right: x, bottom: -h, top: h },
    { left: -w, right: w, bottom: -y, top: y },
  ];
  // 一次裁切整個十字形，以免在中央重複填色或產生分割線。
  const leftEnd = -x - extension;
  const footprint: clipping.Polygon = [[
    [leftEnd, -h], [-w, -h], [-w, -y], [w, -y], [w, -h], [x, -h],
    [x, h], [w, h], [w, y], [-w, y], [-w, h], [leftEnd, h],
  ]];
  const result: Primitive[] = [];
  for (const shape of existing) {
    if (!checkedLayers.has(shape.layer) || (shape.kind !== 'line' && shape.kind !== 'poly')) continue;
    const pts = shape.pts.map(local);
    if (pts.length < 2) continue;
    const layer = shape.layer;
    for (const rect of rectangles) {
      const { left, right, bottom, top } = rect;
      if (pts.every(p => p.x <= left + tolerance) || pts.every(p => p.x >= right - tolerance) ||
          pts.every(p => p.y <= bottom + tolerance) || pts.every(p => p.y >= top - tolerance)) continue;
      if (shape.kind === 'poly' && shape.fill) {
        const rings = [pts, ...(shape.holes ?? []).map(hole => hole.map(local))];
        const polygon = rings.map(ring => ring.map((p): clipping.Pair => [p.x, p.y]));
        try {
          const parts = pc.intersection(polygon, footprint);
          const convert = (ring: clipping.Ring) => ring.map(([x, y]) => world({ x, y }));
          for (const [ring, ...holes] of parts) {
            result.push({ kind: 'poly', pts: convert(ring), holes: holes.map(convert),
              fill: 'red', fillAlpha: 0.6, stroke: 'red', layer });
          }
          break;
        } catch {
          // 不規則的舊圖面若無法作多邊形交集，仍檢查外框。
        }
      }
      const closed = shape.kind === 'poly' || shape.closed;
      for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
        const clipped = clipSegment(pts[i], pts[(i + 1) % pts.length], rect);
        if (clipped) result.push({ kind: 'line', pts: clipped.map(world), layer, color: 'red', width: 0.25, minPx: 5 });
      }
    }
  }
  return result;
}
