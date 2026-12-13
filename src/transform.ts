import type { CadElement, Point2D } from './types';

export function transformElement(
  el: any,
  dx: number,
  dy: number,
  angleRad: number,
  center: Point2D
): any {
  const quarter = angleRad / (Math.PI / 2);
  const cos = Number.isInteger(quarter) ? Math.round(Math.cos(angleRad)) : Math.cos(angleRad);
  const sin = Number.isInteger(quarter) ? Math.round(Math.sin(angleRad)) : Math.sin(angleRad);

  const tx = (pt: Point2D) => {
    if (!pt) return pt;
    if (!angleRad) return { x: pt.x + dx, y: pt.y + dy };
    const rx = center.x + (pt.x - center.x) * cos - (pt.y - center.y) * sin;
    const ry = center.y + (pt.x - center.x) * sin + (pt.y - center.y) * cos;
    return { x: rx + dx, y: ry + dy };
  };

  const copy = { ...el };

  if (copy.pStart1) copy.pStart1 = tx(copy.pStart1);
  if (copy.pStart2) copy.pStart2 = tx(copy.pStart2);
  if (copy.p1) copy.p1 = tx(copy.p1);
  if (copy.p2) copy.p2 = tx(copy.p2);

  if (copy.points) {
    copy.points = copy.points.map((p: Point2D) => tx(p));
  }
  if (copy.cpLeft) {
    copy.cpLeft = copy.cpLeft.map((p: Point2D) => tx(p));
  }
  if (copy.cpRight) {
    copy.cpRight = copy.cpRight.map((p: Point2D) => tx(p));
  }
  // 整體移動與陣列複製保留兩版的相對位置。局部編輯節點不改變圈選範圍。
  if (copy.refuge?.boundary) copy.refuge = { ...copy.refuge, boundary: copy.refuge.boundary.map(tx) };
  if (copy.landingCut) copy.landingCut = { ...copy.landingCut, previous:copy.landingCut.previous.map(tx) };
  if (copy.previousRefuge) {
    const old = copy.previousRefuge;
    copy.previousRefuge = {
      points: old.points.map(tx), cpLeft: old.cpLeft?.map(tx), cpRight: old.cpRight?.map(tx),
      refuge: { ...old.refuge, boundary: old.refuge.boundary?.map(tx) },
    };
  }

  // sketch_circle
  if (copy.center) copy.center = tx(copy.center);

  // crosswalk
  if (copy.pA1) copy.pA1 = tx(copy.pA1);
  if (copy.pA2) copy.pA2 = tx(copy.pA2);
  if (copy.pB1) copy.pB1 = tx(copy.pB1);
  if (copy.pB2) copy.pB2 = tx(copy.pB2);

  // three_center_curve outputs
  if (copy.pStart) copy.pStart = tx(copy.pStart);
  if (copy.pIntersection) copy.pIntersection = tx(copy.pIntersection);
  if (copy.pEnd) copy.pEnd = tx(copy.pEnd);

  if (copy.O1) copy.O1 = tx(copy.O1);
  if (copy.O2) copy.O2 = tx(copy.O2);
  if (copy.O3) copy.O3 = tx(copy.O3);
  if (copy.T1) copy.T1 = tx(copy.T1);
  if (copy.C12) copy.C12 = tx(copy.C12);
  if (copy.C23) copy.C23 = tx(copy.C23);
  if (copy.T2) copy.T2 = tx(copy.T2);

  // text
  if (copy.p) copy.p = tx(copy.p);

  // 旋轉時同步更新具方向性的物件
  if (angleRad && (copy.type === 'road_arrow' || copy.type === 'road_text' || copy.type === 'text' || (copy.type === 'parking_space' && copy.angle !== undefined))) {
    copy.angle = (copy.angle || 0) + angleRad;
  }

  if (angleRad && copy.type === 'island' && copy.hasHatching) {
    const angle = (copy.hatchAngle ?? 45) + angleRad * 180 / Math.PI;
    copy.hatchAngle = ((angle % 360 + 540) % 360) - 180;
  }
  return copy;
}

export interface TransformStep {
  dx: number;
  dy: number;
  degrees: number;
  pivot: Point2D;
  copies: number; // 0 表示移動原物件
}

/** 各份直接從原幾何計算，避免多次旋轉累積誤差。位移沿世界座標軸。 */
export function transformSelection(items: CadElement[], step: TransformStep): CadElement[] {
  const { dx, dy, degrees, pivot, copies } = step;
  if (![dx, dy, degrees, pivot.x, pivot.y].every(Number.isFinite) ||
      !Number.isInteger(copies) || copies < 0 || copies > 100) return [];
  const result: CadElement[] = [];
  for (let i = 1; i <= Math.max(1, copies); i++) {
    const ids = new Map<string, string>();
    if (copies) {
      for (const el of items) ids.set(el.id, `${el.type}-${crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-")}`);
    }
    for (const el of items) {
      const moved: CadElement = transformElement(el, dx * i, dy * i, degrees * i * Math.PI / 180, pivot);
      if (copies) {
        moved.id = ids.get(el.id)!;
        if (moved.type === 'island' && moved.outerCurveId) moved.outerCurveId = ids.get(moved.outerCurveId);
      }
      result.push(moved);
    }
  }
  return result;
}

/** 純旋轉陣列繞回原位時會產生完全重疊的副本。 */
export function firstRepeatedCopy(degrees: number, copies: number): number | undefined {
  for (let i = 1; i <= Math.min(100, copies); i++) {
    const angle = degrees * i;
    if (Math.abs(angle - 360 * Math.round(angle / 360)) < 1e-9) return i;
  }
}
