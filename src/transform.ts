import type { Point2D } from './types';

export function transformElement(
  el: any,
  dx: number,
  dy: number,
  angleRad: number,
  center: Point2D
): any {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);

  const tx = (pt: Point2D) => {
    if (!pt) return pt;
    const rx = center.x + (pt.x - center.x) * cos - (pt.y - center.y) * sin;
    const ry = center.y + (pt.x - center.x) * sin + (pt.y - center.y) * cos;
    return { x: rx + dx, y: ry + dy };
  };

  const copy = { ...el };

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

  return copy;
}
