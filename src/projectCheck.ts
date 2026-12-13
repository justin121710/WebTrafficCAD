import type { Point2D } from './types';

const point = (p: Point2D) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
const positive = (v: number) => Number.isFinite(v) && v > 0;
const pointFields: Record<string, string[]> = {
  sketch_circle:['center'], parking_space:['p1','p2'], text:['p'], road_text:['p'], road_arrow:['p'],
  angular_dimension:['center','pStart1','pStart2'], crosswalk:['pA1','pA2','pB1','pB2'],
  moto_box:['p1','p2'], moto_turn_box:['p1','p2'],
  three_center_curve:['pStart','pIntersection','pEnd','O1','O2','O3','T1','T2','C12','C23'],
};
const paths = new Set(['guideline','yellow_double','white_double','white_dashed','yellow_dashed','white_solid',
  'red_solid','yellow_solid','smart_path','BuildingLine','crossing_dashed','stop_line','yield_line','Sidewalk',
  'bicycle_lane','reversible_lane','parking_zone','measurement','island','three_center_curve']);

// 驗證後才替換文件、清除復原堆疊或覆蓋自動暫存。舊線段仍支援 p1、p2。
export function projectError(data: any): string {
  if (!Array.isArray(data?.cad?.elements)) return '找不到 CAD 圖面資料。';
  const ids = new Set<string>();
  for (const [i, el] of data.cad.elements.entries()) {
    const bad = `第 ${i + 1} 個物件`;
    if (typeof el?.id !== 'string' || !el.id || ids.has(el.id)) return bad + '缺少識別碼或識別碼重複。';
    ids.add(el.id);
    const keys = Object.hasOwn(pointFields, el.type) ? pointFields[el.type] : null;
    if (!keys && !paths.has(el.type)) return bad + '的類型無法辨識。';
    if (keys?.some(k => !point(el[k]))) return bad + '缺少有效座標。';
    for (const key of ['points','cpLeft','cpRight']) {
      if (el[key] != null && (!Array.isArray(el[key]) || !el[key].every(point))) return bad + '含無效節點。';
    }
    if (paths.has(el.type)) {
      const min = ['island','Sidewalk'].includes(el.type) ? 3 : 2;
      if (!(el.points?.length >= min) && !(min === 2 && !el.points && point(el.p1) && point(el.p2)))
        return bad + '的節點不足。';
    }
    if (el.type === 'three_center_curve' && ![el.R1,el.R2,el.R3].every(positive)) return bad + '的曲線半徑無效。';
    if (el.refuge && (!Number.isFinite(el.refuge.clearance) || el.refuge.clearance < 0 ||
        (el.refuge.radius != null && (!Number.isFinite(el.refuge.radius) || el.refuge.radius < 0)) ||
        (el.refuge.sourceKeys != null && (!Array.isArray(el.refuge.sourceKeys) ||
          el.refuge.sourceKeys.some((key: unknown) => typeof key !== 'string') || el.refuge.sourceKeys.length !== el.refuge.sources?.length)) ||
        !Array.isArray(el.refuge.sources) || el.refuge.sources.some((s: unknown) => typeof s !== 'string')))
      return bad + '的庇護島檢核資料不完整。';
    if (el.type === 'sketch_circle' && !positive(el.radius)) return bad + '的圓半徑無效。';
    if (['text','road_text'].includes(el.type) && typeof el.text !== 'string') return bad + '的文字無效。';
    if (['stripeWidth','hatchSpacing'].some(k => el[k] != null && !positive(el[k])) ||
        (el.stripeGap != null && !(Number.isFinite(el.stripeGap) && el.stripeGap >= 0))) return bad + '的間距或線寬無效。';
  }
  for (const n of [data.settings?.minorGridInterval,data.settings?.majorGridInterval]) {
    if (n != null && (!Number.isFinite(n) || n < 0)) return '網格間距無效。';
  }
  const bg = data.bgImage;
  if (bg != null && (typeof bg.src !== 'string' || !bg.src || !point(bg) || !positive(bg.widthMeters) ||
      !positive(bg.heightMeters) || (bg.fileName != null && typeof bg.fileName !== 'string')))
    return '底圖缺少有效的圖檔、位置或尺寸。';
  if (data.simulation?.version === 2) {
    const simPaths = data.simulation.paths;
    if (!Array.isArray(simPaths)) return '軌跡資料不完整。';
    const seen = new Set<string>();
    for (const [i, path] of simPaths.entries()) {
      if (!path?.source || !['polyline','freehand','pen','intersection'].includes(path.source.kind))
        return `第 ${i+1} 條軌跡缺少有效來源。`;
      if (path.id != null && (typeof path.id !== 'string' || !path.id || seen.has(path.id))) return `第 ${i+1} 條軌跡的識別碼無效或重複。`;
      if (path.id) seen.add(path.id);
    }
  }
  return '';
}
