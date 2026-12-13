import { useRef, type PointerEvent, type Dispatch, type SetStateAction } from 'react';
import type { Point2D, ViewportState } from '../types';
import { viewGesture } from '../viewport';

export function CanvasNavigation({ setViewport }: { setViewport: Dispatch<SetStateAction<ViewportState>> }) {
  const fingers = useRef(new Map<number, Point2D>());
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 };
  };
  const release = (e: PointerEvent) => { fingers.current.delete(e.pointerId); };
  return <div id="canvas-navigation" className="absolute inset-0 z-30 cursor-grab active:cursor-grabbing touch-none select-none"
    onPointerDown={e => {
      e.preventDefault();
      if (fingers.current.size >= 2) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      fingers.current.set(e.pointerId, point(e));
    }}
    onPointerMove={e => {
      if (!fingers.current.has(e.pointerId)) return;
      const before = [...fingers.current.values()];
      fingers.current.set(e.pointerId, point(e));
      const after = [...fingers.current.values()];
      setViewport(prev => viewGesture(prev, before, after));
    }}
    onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
    onContextMenu={e => e.preventDefault()}>
    <span className="pointer-events-none absolute top-3 left-3 rounded px-3 py-2 bg-zinc-900/90 text-sky-200">
      單指平移 · 雙指縮放
    </span>
  </div>;
}
