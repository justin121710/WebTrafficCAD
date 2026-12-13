import type { Point2D, ThreeCenterCurveElement } from './types';

export interface CornerParameters {
  R1: number;
  R2: number;
  R3: number;
  angle1: number;
  angle3: number;
}

export const defaultCorner: CornerParameters = { R1: 30, R2: 10, R3: 30, angle1: 15, angle3: 15 };
export const radians = Math.PI / 180;

export function cornerError({ R1, R2, R3, angle1, angle3 }: CornerParameters, turn: number) {
  if (![R1, R2, R3].every(v => Number.isFinite(v) && v >= 0.1 && v <= 10000))
    return '各段半徑請輸入 0.1 至 10,000 m。';
  if (R1 <= R2 || R3 <= R2) return '入口與出口半徑須大於主弧半徑 R2。';
  if (!Number.isFinite(turn) || turn < 0.01 || turn > 179.99) return '轉向角須介於 0.01° 與 179.99°，兩條切線不可共線。';
  if (![angle1, angle3].every(v => Number.isFinite(v) && v >= 0.001) || turn - angle1 - angle3 < 0.001 - 1e-9)
    return '三個圓心角都須至少 0.001°。請減小兩端角度或增大轉向角。';
  return '';
}

const diff = (p: Point2D, q: Point2D) => ({ x: p.x - q.x, y: p.y - q.y });
const cross = (a: Point2D, b: Point2D) => a.x * b.y - a.y * b.x;
const length = (p: Point2D) => Math.hypot(p.x, p.y);
const direction = (a: Point2D, b: Point2D) => Math.atan2(cross(a, b), a.x * b.x + a.y * b.y);

export interface CornerPlacement {
  pi: Point2D;
  heading: number; // 入口行進方向，自 +X 逆時針，度
  turn: number;    // 方向變化量的絕對值，度
  left: boolean;
}

export function placementFromPoints(start: Point2D, pi: Point2D, end: Point2D): CornerPlacement {
  const incoming = diff(pi, start), outgoing = diff(end, pi);
  const angle = direction(incoming, outgoing);
  return {
    pi, left: angle > 0, heading: Math.atan2(incoming.y, incoming.x) / radians,
    turn: Math.min(length(incoming), length(outgoing)) < 1e-7 ? NaN : Math.abs(angle) / radians,
  };
}

// 局部 x 沿進口方向、y 朝轉彎內側。三段位移的和 = t1·(1,0) + t2·(cos Δ,sin Δ)。
// 先由 y 分量求出口切距，再反算入口切距。各弧共用接點處的法向量，故相切。
export function buildCorner(id: string, p: CornerPlacement, options: CornerParameters): ThreeCenterCurveElement | null {
  const { pi, left, heading, turn } = p;
  if (cornerError(options, turn) || ![pi.x, pi.y, heading].every(Number.isFinite)) return null;
  const { R1, R2, R3, angle1, angle3 } = options;
  const delta = turn * radians;
  const bounds = [0, angle1 * radians, (turn - angle3) * radians, delta];
  const radii = [R1, R2, R3];
  const dx = radii.reduce((s, r, i) => s + r * (Math.sin(bounds[i + 1]) - Math.sin(bounds[i])), 0);
  const dy = radii.reduce((s, r, i) => s + r * (Math.cos(bounds[i]) - Math.cos(bounds[i + 1])), 0);
  const t2 = dy / Math.sin(delta), t1 = dx - t2 * Math.cos(delta);
  const c = Math.cos(heading * radians), s = Math.sin(heading * radians);
  const sign = left ? 1 : -1;
  const world = (x: number, y: number) => ({ x: pi.x + c * x - sign * s * y, y: pi.y + s * x + sign * c * y });
  const T1 = world(-t1, 0), T2 = world(t2 * Math.cos(delta), t2 * Math.sin(delta));
  const points = [T1], centers: Point2D[] = [], contacts: Point2D[] = [];
  let x = -t1, y = 0;
  radii.forEach((r, i) => {
    const a = bounds[i], sweep = bounds[i + 1] - a;
    const ox = x - r * Math.sin(a), oy = y + r * Math.cos(a);
    centers.push(world(ox, oy));
    // 取樣只供顯示、選取及鎖點。圓弧長度和 DXF 直接使用解析幾何。
    const count = Math.max(1, Math.ceil(sweep / (2 * Math.acos(1 - 0.001 / r))));
    for (let j = 1; j <= count; j++) {
      const angle = a + sweep * j / count;
      x = ox + r * Math.sin(angle);
      y = oy - r * Math.cos(angle);
      points.push(world(x, y));
    }
    contacts.push(points[points.length - 1]);
  });
  points[points.length - 1] = T2;
  return { id, type: 'three_center_curve', pStart: T1, pIntersection: pi, pEnd: T2,
    R1, R2, R3, angle1, angle3, O1: centers[0], O2: centers[1], O3: centers[2],
    T1, C12: contacts[0], C23: contacts[1], T2, points };
}

// 保留舊版的四參數呼叫方式。點只定義切線方向，不限制長度。
export function solveThreeCenteredCurve(start: Point2D, pi: Point2D, end: Point2D, R2: number) {
  const p = placementFromPoints(start, pi, end);
  const result = buildCorner('', p, { ...defaultCorner, R1: 3 * R2, R2, R3: 3 * R2 });
  return result && { ...result, pStart: start, pEnd: end, isCcw: p.left };
}

export function cornerReport(curve: ThreeCenterCurveElement) {
  const { T1, T2, C12, C23, O1, O2, O3, R1, R2, R3, pIntersection: pi } = curve;
  const p = placementFromPoints(T1, pi, T2);
  const joints = [T1, C12, C23, T2];
  const arcs = [O1, O2, O3].map((center, i) => {
    const start = joints[i], end = joints[i + 1];
    const v = diff(start, center), w = diff(end, center);
    const angle = Math.abs(direction(v, w));
    const r = [R1, R2, R3][i];
    const a0 = Math.atan2(p.left ? v.y : w.y, p.left ? v.x : w.x);
    return { start, end, center, r, angle, length: r * angle, a0, a1: a0 + angle };
  });
  return {
    ...p, arcs, total: arcs.reduce((s, a) => s + a.length, 0),
    t1: length(diff(T1, pi)), t2: length(diff(T2, pi)),
    offset1: (R1 - R2) * (1 - Math.cos(arcs[0].angle)),
    offset3: (R3 - R2) * (1 - Math.cos(arcs[2].angle)),
  };
}
