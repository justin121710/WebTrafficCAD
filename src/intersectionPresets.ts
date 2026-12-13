import type { CornerParameters } from './threeCenter';
import { type RoadOptions, validRoad, templateCorner } from './templates';
import type { Point2D } from './types';

export interface IntersectionSettings {
  customEast: RoadOptions;
  north: RoadOptions;
  linked: boolean;
  corner?: CornerParameters;
  options: { motoBox: boolean; arrows: boolean; title: boolean };
  append: boolean;
  automatic: boolean;
  manual: Point2D;
  degrees: number;
  roadId: string;
  gap: number;
}

export interface IntersectionPreset {
  name: string;
  settings: IntersectionSettings;
}

function readRoad(value: unknown): RoadOptions | null {
  if (!value || typeof value !== 'object') return null;
  const { lanes, laneWidth, armLength } = value as RoadOptions;
  const road = { lanes, laneWidth, armLength };
  return Number.isFinite(laneWidth) && Number.isFinite(armLength) && validRoad(road) ? road : null;
}

const within = (value: number, limit: number) => Number.isFinite(value) && Math.abs(value) <= limit;

// 舊專案沒有方案清單。損壞的個別方案不應妨礙其他方案或原圖載入。
export function readPresets(value: unknown): IntersectionPreset[] {
  if (!Array.isArray(value)) return [];
  const names = new Set<string>();
  const result: IntersectionPreset[] = [];
  for (const item of value) {
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    const s = item?.settings as IntersectionSettings | undefined;
    if (!name || names.has(name) || !s?.options || !s.manual) continue;
    const customEast = readRoad(s.customEast), north = readRoad(s.north);
    const { linked, append, automatic, degrees, gap, roadId } = s;
    const { motoBox, arrows, title } = s.options;
    const { x, y } = s.manual;
    if (!customEast || !north || typeof roadId !== 'string' ||
        ![linked, append, automatic, motoBox, arrows, title].every(v => typeof v === 'boolean') ||
        !within(x, 1e7) || !within(y, 1e7) || !within(degrees, 360) || !within(gap, 1000) || gap < 0) continue;
    let corner: CornerParameters | undefined;
    if (s.corner !== undefined) {
      if (!s.corner || typeof s.corner !== 'object') continue;
      const { R1, R2, R3, angle1, angle3 } = s.corner;
      corner = { R1, R2, R3, angle1, angle3 };
      if (templateCorner({ ...customEast, northSouth: linked ? customEast : north, motoBox, arrows, corner }).error) continue;
    }
    names.add(name);
    result.push({ name, settings: { customEast, north, linked, append, automatic, ...(corner && { corner }), manual: { x, y },
      options: { motoBox, arrows, title }, degrees, gap, roadId } });
  }
  return result;
}

// 只儲存使用中的數值。切換自動定位等選項前，隱藏欄位可能仍是未完成的輸入。
export function presetSettings(s: IntersectionSettings, east: RoadOptions, hasDrawing: boolean): IntersectionSettings {
  const connected = s.append && !!s.roadId;
  return {
    ...s, customEast: east, north: s.linked ? east : s.north,
    append: !hasDrawing || s.append,
    automatic: connected || s.automatic,
    manual: connected || s.automatic ? { x: 0, y: 0 } : s.manual,
    degrees: connected ? 0 : s.degrees,
    gap: connected ? s.gap : 0, roadId: connected ? s.roadId : '',
  };
}
