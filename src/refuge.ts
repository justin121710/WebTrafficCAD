import * as clipping from 'polygon-clipping';
import type { Point2D as Pt } from './types';
import { expandConvex, unionPolygons } from './simulation/analysis';
import { bboxOf, bboxOverlap, dist, distanceToPolygonEdges, pointInPolygon, segmentsIntersect, sub, cross, dot, unit, add, mul } from './simulation/geom';

const pc = (clipping as typeof clipping & { default?: typeof clipping }).default ?? clipping;
export interface RefugeInput { boundary: Pt[]; hulls: Pt[][]; clearance: number; radius?: number }
export interface Candidate { points: Pt[]; area: number; center: Pt; diameter: number; touchesBoundary: boolean }
export interface RefugeResult { candidates: Candidate[]; holes: number; excluded: Pt[][][]; error?: string }

export function areaOf(points: Pt[]) {
  return Math.abs(points.reduce((sum, p, i) => sum +
    cross(sub(p, points[0]), sub(points[(i + 1) % points.length], points[0])), 0)) / 2;
}

export function boundaryError(points: Pt[]) {
  if (points.length < 3 || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return '請至少圈選三個有效點。';
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n], c = points[(i + 2) % n];
    if (dist(a, b) < 0.001 || (Math.abs(cross(sub(b, a), sub(c, b))) < 1e-10 && dot(sub(b, a), sub(c, b)) < 0))
      return '圈選範圍有重複點或折返，請重新圈選。';
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue;
      if (segmentsIntersect(a, b, points[j], points[(j + 1) % n])) return '圈選邊界不可自交，請依序點選周界。';
    }
  }
  return areaOf(points) < 0.01 ? '圈選面積過小，請放大範圍。' : '';
}

// 以格點搜尋可實際放入的圓，逐次局部細化。直徑取下界，不能代表全島最小寬度。
function room(points: Pt[]) {
  const { minX, minY, maxX, maxY } = bboxOf(points);
  let center = points[0], radius = 0;
  let dx = (maxX - minX) / 16, dy = (maxY - minY) / 16;
  let origin = { x: minX, y: minY };
  for (let level = 0; level < 5; level++) {
    for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) {
      const p = { x: origin.x + i * dx, y: origin.y + j * dy };
      if (!pointInPolygon(p, points)) continue;
      const d = distanceToPolygonEdges(p, points);
      if (d > radius) { center = p; radius = d; }
    }
    origin = { x: center.x - 2 * dx, y: center.y - 2 * dy };
    dx /= 4;
    dy /= 4;
  }
  return { center, diameter: Math.floor(2 * radius * 1000) / 1000 };
}

// 布林運算外環為逆時針。只修剪凸角，兩端各最多取相鄰邊長的 45%，
// 保留掃掠形成的凹弧與細節。最後和原始區域取交集，絕不向車道擴張。
function roundCorners(points: Pt[], radius: number) {
  const outline: Pt[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i], prev = points[(i + points.length - 1) % points.length], next = points[(i+1) % points.length];
    const incoming = unit(sub(p, prev)), outgoing = unit(sub(next, p));
    const turn = Math.atan2(cross(incoming, outgoing), dot(incoming, outgoing));
    if (turn < Math.PI / 12) { outline.push(p); continue; }
    const tangent = Math.tan(turn / 2);
    const cut = Math.min(radius * tangent, 0.45 * Math.min(dist(prev,p), dist(p,next)));
    const r = cut / tangent;
    if (r < 0.001) { outline.push(p); continue; }
    const start = sub(p, mul(incoming, cut));
    const center = add(start, mul({ x: -incoming.y, y: incoming.x }, r));
    const angle = Math.atan2(-incoming.x, incoming.y);
    const n = Math.max(2, Math.ceil(turn / (2 * Math.acos(1 - 0.001 / r))));
    outline.push(start);
    for (let j = 1; j < n; j++) {
      const a = angle + turn * j / n;
      outline.push({ x: center.x + r * Math.cos(a), y: center.y + r * Math.sin(a) });
    }
    outline.push(add(p, mul(outgoing, cut)));
  }
  return outline;
}

export function bufferedSweeps(near:Pt[][], clearance:number, origin:Pt) {
    let union = unionPolygons(near.map(h => expandConvex(h, clearance)));
    if (!union.length) {
      // 幾乎重合的掃掠邊可能令浮點布林運算失敗。以局部微米整數重算，
      // 額外外擴 2 μm 抵銷雙軸取整誤差，不得縮減指定淨距。
      const o = origin, scale = 1e6;
      const grid = near.map(h => expandConvex(h, clearance + 2 / scale).map(p => ({
        x: Math.round((p.x - o.x) * scale), y: Math.round((p.y - o.y) * scale),
      })));
      union = unionPolygons(grid).map(poly => poly.map(ring => ring.map(p => ({
        x: o.x + p.x / scale, y: o.y + p.y / scale,
      }))));
    }
    return union;
}

export function findRefuges({ boundary, clearance, hulls, radius = 0 }: RefugeInput): RefugeResult {
  const fail = (error: string): RefugeResult => ({ candidates: [], excluded: [], holes: 0, error });
  const invalid = boundaryError(boundary);
  if (invalid) return fail(invalid);
  if (!Number.isFinite(clearance) || clearance < 0 || clearance > 20) return fail('淨距請輸入 0 至 20 m。');
  if (!Number.isFinite(radius) || radius < 0 || radius > 20) return fail('圓角半徑請輸入 0 至 20 m。');
  if (!hulls.length || hulls.some(h => h.length < 3 || h.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))))
    return fail('缺少完整掃掠範圍，請檢查模擬結果。');
  const bounds = bboxOf(boundary);
  // 外切十二邊形近似圓形緩衝，篩除遠端車身時也須計入外接半徑。
  const near = hulls.filter(h => bboxOverlap(bounds, bboxOf(h), clearance / Math.cos(Math.PI / 12) + 0.001));
  const outside = '圈選範圍與掃掠及淨距帶沒有交集，請重新圈選或檢查軌跡。';
  if (!near.length) return fail(outside);
  try {
    const union = bufferedSweeps(near,clearance,boundary[0]);
    if (!union.length) return fail('掃掠聯集計算失敗，請縮小圈選範圍。');
    const ring = (pts: Pt[]) => pts.map((p): clipping.Pair => [p.x, p.y]);
    const open = (pts: clipping.Ring) => pts.slice(0, -1).map(([x,y]) => ({ x, y }));
    const mask = [ring(boundary)];
    const blocked = union.map(poly => poly.map(ring));
    const excluded = pc.intersection(mask, blocked).map(poly => poly.map(open));
    if (!excluded.length) return fail(outside);
    const candidates: Candidate[] = [];
    let holes = 0;
    for (const poly of pc.difference(mask, blocked)) {
      // 單一島體目前只支援無孔多邊形，禁止將內部掃掠區填回。
      if (poly.length !== 1) { holes++; continue; }
      const raw = open(poly[0]);
      const touchesBoundary = raw.some(p => distanceToPolygonEdges(p, boundary) < 1e-6);
      const shapes = radius > 0 ? pc.intersection(poly, [ring(roundCorners(raw, radius))]) : [poly];
      for (const shape of shapes) {
        if (shape.length !== 1) { holes++; continue; }
        const points = open(shape[0]), area = areaOf(points);
        if (area < 0.0001) continue;
        candidates.push({ points, area, touchesBoundary, ...room(points) });
      }
    }
    candidates.sort((a, b) => b.area - a.area);
    return { candidates, holes, excluded };
  } catch {
    return fail('邊界裁切失敗，請調整圈選範圍。');
  }
}
