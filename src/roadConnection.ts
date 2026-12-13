import type { CadElement, LineElement, Point2D } from './types';
import { placeDrawing } from './placement';

type Segment = LineElement & { points: [Point2D, Point2D] };
const epsilon = 1e-6;
const near = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y) < epsilon;

function straight(el: CadElement): el is Segment {
  if (el.type !== 'white_solid' && el.type !== 'white_dashed' && el.type !== 'yellow_double') return false;
  const { points, cpLeft, cpRight } = el;
  return points?.length === 2 && !near(points[0], points[1]) && !el.isLeftTurnGuide &&
    [cpLeft, cpRight].every(arr => !arr || (arr.length === 2 && arr.every((p, i) => near(p, points[i]))));
}

export interface RoadEnd {
  axis: Segment;
  direction: Point2D;
  lanes: number;
  laneWidth: number;
  lines: Segment[];
}

/** 僅接受端點齊平、雙向對稱、車道等寬且控制點未彎曲的直路。 */
export function roadEnds(elements: CadElement[]): RoadEnd[] {
  const segments = elements.filter(straight);
  const ends: RoadEnd[] = [];
  for (const axis of segments) {
    if (axis.type !== 'yellow_double') continue;
    const [a, b] = axis.points;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const x = (b.x - a.x) / length, y = (b.y - a.y) / length;
    const offsets: { line: Segment; d: number }[] = [];
    for (const line of segments) {
      const [start, end] = line.points;
      const dx = end.x - b.x, dy = end.y - b.y;
      if (Math.abs(dx * x + dy * y) > epsilon || Math.hypot(dx, dy) > 30 + epsilon) continue;
      const sx = end.x - start.x, sy = end.y - start.y;
      if (sx * x + sy * y <= 0 || Math.abs(sy * x - sx * y) > epsilon) continue;
      offsets.push({ line, d: dy * x - dx * y });
    }
    offsets.sort((p, q) => Math.abs(p.d) - Math.abs(q.d));
    const edge = offsets.find(item => item.line.type === 'white_solid');
    if (!edge) continue;
    const width = Math.abs(edge.d);
    const row = offsets.filter(({ d }) => Math.abs(d) <= width + epsilon).sort((p, q) => p.d - q.d);
    const lanes = (row.length - 1) / 2;
    if (!Number.isInteger(lanes) || lanes < 1 || lanes > 6 || row[lanes].line !== axis) continue;
    const laneWidth = Math.min(5, Math.max(2.5, width / lanes));
    if (!row.every(({ line, d }, i) => {
      const index = Math.abs(i - lanes);
      const type = index === lanes ? 'white_solid' : index === 0 ? 'yellow_double' : 'white_dashed';
      return line.type === type && Math.abs(d - (i - lanes) * laneWidth) < epsilon;
    })) continue;
    // 已有反向路臂對接時，不再提供此端點。
    if (segments.some(s => s !== axis && s.type === 'yellow_double' && s.points.some(p => near(p, b)))) continue;
    ends.push({ axis, direction: { x, y }, lanes, laneWidth, lines: row.map(r => r.line) });
  }
  return ends;
}

/** 將新範本的西側接至既有路端，沿用原有標線 ID、線寬與虛線週期。 */
export function connectRoad(source: RoadEnd, template: CadElement[], gap: number) {
  const west = roadEnds(template).find(e => e.direction.x < -0.999999);
  if (!west || source.lanes !== west.lanes || Math.abs(source.laneWidth - west.laneWidth) > epsilon ||
      !Number.isFinite(gap) || gap < 0 || gap > 1000) return null;
  const { x, y } = source.direction;
  const degrees = Math.atan2(y, x) * 180 / Math.PI;
  const distance = gap - west.axis.points[1].x;
  const end = source.axis.points[1];
  const center = { x: end.x + x * distance, y: end.y + y * distance };
  if (Math.max(Math.abs(center.x), Math.abs(center.y)) > 1e7) return null;
  const placed = placeDrawing(template, center, degrees);
  // 兩組路臂朝向相反，左、右車道順序亦相反。
  const matches = new Map(west.lines.map((line, i) => [line.id, source.lines[source.lines.length - 1 - i]]));
  const plan = placed.map(el => {
    const old = matches.get(el.id);
    if (!old || !straight(el)) return el;
    const points = [old.points[0], el.points[0]];
    return { ...old, points, cpLeft: points.map(p => ({ ...p })), cpRight: points.map(p => ({ ...p })) };
  });
  return { plan, center, degrees };
}

export function joinDrawing(elements: CadElement[], plan: CadElement[]) {
  const replacements = new Map(plan.map(el => [el.id, el]));
  const ids = new Set(elements.map(el => el.id));
  return [...elements.map(el => replacements.get(el.id) ?? el), ...plan.filter(el => !ids.has(el.id))];
}
