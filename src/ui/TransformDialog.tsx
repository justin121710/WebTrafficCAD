import { useEffect, useMemo, useRef, useState } from 'react';
import type { CadElement, Point2D } from '../types';
import { firstRepeatedCopy, transformSelection } from '../transform';
import { drawingShapes } from '../placement';
import { primitivesBounds } from '../markings';
import { renderPrimitives } from '../renderPrimitives';

function Preview({ original, result, pivot }: { original: CadElement[]; result: CadElement[]; pivot: Point2D }) {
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
    renderPrimitives(ctx, after, { ...view, overrideColor: '#67e8f9' });
    const p = w2s(pivot.x, pivot.y);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x - 14, p.y); ctx.lineTo(p.x + 14, p.y);
    ctx.moveTo(p.x, p.y - 14); ctx.lineTo(p.x, p.y + 14);
    ctx.stroke();
  }, [before, result, pivot]);
  return <div className="min-w-0 bg-[#0f1115] rounded border border-white/10">
    <canvas aria-label="選取物件變換預覽" ref={canvas} width={800} height={800} className="w-full" />
    <p className="py-2 text-center border-t border-white/10 text-slate-400">原位置　<span className="text-cyan-300">變換結果</span>　<span className="text-amber-300">＋ 旋轉中心</span></p>
  </div>;
}

interface Props {
  items: CadElement[];
  center: Point2D;
  onClose: () => void;
  onApply: (result: CadElement[], copy: boolean) => void;
}

export function TransformDialog({ items, center, onClose, onApply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const [copy, setCopy] = useState(false);
  const [custom, setCustom] = useState(false);
  const [values, setValues] = useState({ dx: 0, dy: 0, degrees: 0, x: center.x, y: center.y, copies: 1 });
  const { dx, dy, degrees, x, y, copies } = values;
  const pivot = useMemo(() => custom ? { x, y } : center, [custom, x, y, center]);
  const maxCopies = Math.min(100, Math.floor(5000 / items.length));
  const valid = [dx, dy, pivot.x, pivot.y].every(n => Math.abs(n) <= 1e7) && Math.abs(degrees) <= 360 &&
    (!copy || (Number.isInteger(copies) && copies >= 1 && copies <= maxCopies));
  const unchanged = dx === 0 && dy === 0 && degrees % 360 === 0;
  const repeated = copy && valid && !unchanged && !dx && !dy ? firstRepeatedCopy(degrees, copies) : undefined;
  const result = useMemo(() => valid && !unchanged
    ? transformSelection(items, { dx, dy, degrees, pivot, copies: copy ? copies : 0 }) : [],
    [valid, unchanged, items, dx, dy, degrees, pivot, copy, copies]);
  function number(key: keyof typeof values, label: string, limit = 1e7) {
    return <label className="block min-w-0">{label}
      <input type="number" required min={key === 'copies' ? 1 : -limit} max={limit} step={key === 'copies' ? 1 : 'any'}
        className="mt-1 w-full rounded bg-[#11151a] border border-white/20 invalid:border-red-400 p-2 font-mono"
        value={Number.isNaN(values[key]) ? '' : values[key]} onFocus={e => e.target.select()}
        onChange={e => setValues({ ...values, [key]: e.target.valueAsNumber })} />
    </label>;
  }
  return <dialog ref={dialog} aria-labelledby="transform-title" onCancel={onClose} onKeyDown={e => e.stopPropagation()}
    className="m-auto w-[740px] max-w-[95vw] rounded-md border border-white/15 bg-[#20242b] text-slate-100 backdrop:bg-black/65 shadow-xl">
    <form onSubmit={e => { e.preventDefault(); if (result.length) onApply(result, copy); }}>
      <h2 id="transform-title" className="px-5 py-4 text-base font-semibold border-b border-white/10">精確變換 · 已選取 {items.length} 個物件</h2>
      <div className="grid sm:grid-cols-2 gap-5 p-5 items-center">
        <div className="space-y-4 min-w-0">
          <div className="flex gap-4">
            <label><input type="radio" name="mode" checked={!copy} onChange={() => setCopy(false)} /> 移動原物件</label>
            <label><input type="radio" name="mode" disabled={!maxCopies} checked={copy} onChange={() => setCopy(true)} /> 保留原件並複製</label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {number('dx', 'X 位移 (m)')}{number('dy', 'Y 位移 (m)')}
            {number('degrees', '逆時針旋轉 (°)', 360)}
            {copy && number('copies', `複製份數 (1–${maxCopies})`, maxCopies)}
          </div>
          <div className="border-t border-white/10 pt-3 space-y-2">
            <label><input type="checkbox" checked={custom} onChange={e => setCustom(e.target.checked)} /> 自訂旋轉中心</label>
            {custom ? <div className="grid grid-cols-2 gap-3">{number('x', '中心 X (m)')}{number('y', '中心 Y (m)')}</div>
              : <p className="text-slate-400">選取範圍中心 ({+center.x.toFixed(3)}, {+center.y.toFixed(3)}) m</p>}
          </div>
          <p className="text-slate-400 leading-relaxed">先旋轉，再沿圖面座標軸移動。X 正值向右，Y 正值向上。{copy && '每份依序累加角度及位移。'}</p>
          {repeated && <p role="alert" className="text-amber-300">第 {repeated} 份會與原件重疊。建議複製 {repeated - 1} 份。</p>}
          {!maxCopies && <p className="text-amber-300">一次最多新增 5,000 個物件，請縮小選取範圍再複製。</p>}
        </div>
        <Preview original={items} result={result} pivot={pivot} />
      </div>
      <footer className="flex gap-3 items-center px-5 py-3 border-t border-white/10">
        <span aria-live="polite" className="mr-auto text-slate-300">{!valid ? '請檢查欄位，角度限 ±360°。' : unchanged ? '請輸入位移或旋轉角度。' : copy ? `新增 ${result.length} 個物件` : '可用 Ctrl+Z 復原。'}</span>
        <button type="button" onClick={onClose} className="px-3 py-2 hover:bg-white/10 rounded">取消</button>
        <button disabled={!result.length} className="px-4 py-2 rounded bg-slate-100 text-slate-900 disabled:opacity-40">{copy ? '建立副本' : '套用變換'}</button>
      </footer>
    </form>
  </dialog>;
}
