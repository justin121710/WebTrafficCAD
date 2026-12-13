import type { CadElement, Point2D } from './types';
import { getElementPrimitives, primitivesBounds, Primitive } from './markings';
import { transformElement } from './transform';

export function drawingShapes(elements: CadElement[]) {
  return elements.flatMap(el => getElementPrimitives(el));
}

/** 自動並排時留 10 公尺空隙，向右取整以免縮小間隔。 */
export function besideDrawing(existing: Primitive[], rotated: CadElement[]): Point2D {
  const bounds = primitivesBounds(existing);
  if (!Number.isFinite(bounds.maxX)) return { x: 0, y: 0 };
  const left = primitivesBounds(drawingShapes(rotated)).minX;
  return {
    x: Math.ceil(bounds.maxX + 10 - left),
    y: Math.round((bounds.minY + bounds.maxY) / 2),
  };
}

export function placeDrawing(plan: CadElement[], center: Point2D, degrees: number): CadElement[] {
  const angle = degrees * Math.PI / 180;
  return plan.map(el => transformElement(el, center.x, center.y, angle, { x: 0, y: 0 }));
}
