import { useEffect, useMemo, useRef } from 'react';
import type { CadElement, Point2D } from '../types';
import { drawingShapes } from '../placement';
import { primitivesBounds } from '../markings';
import { renderPrimitives } from '../renderPrimitives';

export function SelectionPreview({ original, result, pivot }: { original: CadElement[]; result: CadElement[]; pivot?: Point2D }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const before = useMemo(() => drawingShapes(original), [original]);
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const after = drawingShapes(result);
    const b = primitivesBounds([...before, ...after]);
    ctx.clearRect(0, 0, 800, 800);
    if (!Number.isFinite(b.minX)) return;
    const zoom = 700 / Math.max(1, b.maxX - b.minX, b.maxY - b.minY);
    const w2s = (x: number, y: number) => ({
      x: 400 + (x - (b.minX + b.maxX) / 2) * zoom,
      y: 400 - (y - (b.minY + b.maxY) / 2) * zoom,
    });
    const view = { zoom, w2s, pxScale: 1.8 };
    renderPrimitives(ctx, before, { ...view, overrideColor: '#788899' });
    const highlighted = pivot ? after : after.map(shape => {
      if (shape.kind === 'line') return { ...shape, minPx: Math.max(2.2, shape.minPx ?? 0) };
      if (shape.kind === 'poly') return { ...shape, stroke: shape.stroke ?? shape.fill ?? undefined, strokeWidth: 2 / zoom };
      return shape;
    });
    renderPrimitives(ctx, highlighted, { ...view, overrideColor: '#67e8f9' });
    if (!pivot) return;
    const p = w2s(pivot.x, pivot.y);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x - 14, p.y); ctx.lineTo(p.x + 14, p.y);
    ctx.moveTo(p.x, p.y - 14); ctx.lineTo(p.x, p.y + 14);
    ctx.stroke();
  }, [before, result, pivot]);
  return <div className="min-w-0 bg-[#0f1115] rounded border border-white/10">
    <canvas aria-label={pivot ? "選取物件變換預覽" : "快速選取預覽"} ref={canvas} width={800} height={800} className="w-full" />
    <p className="py-2 text-center border-t border-white/10 text-slate-400">
      {pivot ? <>原位置　<span className="text-cyan-300">變換結果</span>　<span className="text-amber-300">＋ 旋轉中心</span></>
        : <>可見物件　<span className="text-cyan-300">選取結果</span></>}
    </p>
  </div>;
}
