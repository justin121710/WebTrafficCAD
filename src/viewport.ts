import type { Point2D, ViewportState } from './types';

// 低倍率仍可在窄畫布中同時檢視數公里的道路。
export const clampZoom = (zoom: number) => Math.max(0.02, Math.min(220, zoom));

export function fitZoom(canvasWidth: number, canvasHeight: number, width: number, height: number) {
  return clampZoom(0.8 * Math.min(canvasWidth / Math.max(1, width), canvasHeight / Math.max(1, height)));
}

/** 螢幕座標以畫布中心為原點。縮放後將原本指下的世界點對準新指位。 */
export function adjustView(view: ViewportState, from: Point2D, to: Point2D, scale: number): ViewportState {
  const zoom = clampZoom(view.zoom * scale);
  return {
    zoom,
    panX: to.x - (from.x - view.panX) * zoom / view.zoom,
    panY: to.y - (from.y - view.panY) * zoom / view.zoom,
  };
}

export function viewGesture(view: ViewportState, before: Point2D[], after: Point2D[]) {
  if (!before.length || before.length !== after.length) return view;
  if (before.length === 1) return adjustView(view, before[0], after[0], 1);
  const middle = ([p, q]: Point2D[]) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const span = ([p, q]: Point2D[]) => Math.max(1, Math.hypot(p.x - q.x, p.y - q.y));
  return adjustView(view, middle(before), middle(after), span(after) / span(before));
}
