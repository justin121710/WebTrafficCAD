import { useEffect, useMemo, useRef, useState } from 'react';
import { buildCrossroadTemplate, defaultRoad, RoadOptions, validRoad } from '../templates';
import { CadElement } from '../types';
import { besideDrawing, drawingShapes, placeDrawing } from '../placement';
import { Primitive, primitivesBounds } from '../markings';
import { renderPrimitives } from '../renderPrimitives';

const empty: Primitive[] = [];

function Preview({ plan, existing }: { plan: CadElement[]; existing: Primitive[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const shapes = drawingShapes(plan);
    const { minX, maxX, minY, maxY } = primitivesBounds([...existing, ...shapes]);
    const zoom = 752 / Math.max(maxX - minX, maxY - minY);
    ctx.clearRect(0, 0, 800, 800);
    const view = {
      zoom, w2s: (x: number, y: number) => ({
        x: 400 + (x - (minX + maxX) / 2) * zoom,
        y: 400 - (y - (minY + maxY) / 2) * zoom,
      }),
    };
    // 縮圖只加強細線。同步放大文字的最小字級會讓圖名越過預覽邊界。
    const thumbnail = (pr: Primitive) => pr.kind === 'line'
      ? { ...pr, minPx: Math.max(1.8, pr.minPx ?? 0) }
      : pr;
    renderPrimitives(ctx, existing.map(thumbnail), { ...view, overrideColor: '#788899' });
    renderPrimitives(ctx, shapes.map(thumbnail), view);
  }, [plan, existing]);
  return <canvas ref={canvas} width={800} height={800} className="w-full" aria-label="十字路口平面預覽" />;
}

const fields = [
  ['lanes', '單向車道數', 1, 6, 1],
  ['laneWidth', '車道寬 (m)', 2.5, 5, 'any'],
  ['armLength', '路段長 (m)', 32, 300, 'any'],
] as const;

export function IntersectionDesigner({ elements, onClose, onApply }: {
  elements: CadElement[]; onClose: () => void; onApply: (plan: CadElement[], append: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const [east, setEast] = useState(defaultRoad);
  const [north, setNorth] = useState(defaultRoad);
  const [linked, setLinked] = useState(true);
  const [options, setOptions] = useState({ motoBox: true, arrows: true, title: true });
  const [confirm, setConfirm] = useState(false);
  const vertical = linked ? east : north;
  const count = elements.length;
  const [append, setAppend] = useState(count > 0);
  const [automatic, setAutomatic] = useState(true);
  const [manual, setManual] = useState({ x: 0, y: 0 });
  const [degrees, setDegrees] = useState(0);
  const existing = useMemo(() => append ? drawingShapes(elements) : empty, [append, elements]);
  const base = useMemo(() => validRoad(east) && validRoad(vertical)
    ? buildCrossroadTemplate({ ...east, northSouth: vertical, ...options }) : null,
    [east, vertical, options]);

  const rotated = useMemo(() => base && Math.abs(degrees) <= 360
    ? placeDrawing(base, { x: 0, y: 0 }, degrees) : null, [base, degrees]);
  const autoCenter = useMemo(() => rotated && append
    ? besideDrawing(existing, rotated) : { x: 0, y: 0 }, [existing, rotated, append]);
  const center = automatic ? autoCenter : manual;
  const plan = useMemo(() => rotated && Math.max(Math.abs(center.x), Math.abs(center.y)) <= 1e7
    ? placeDrawing(rotated, center, 0) : null, [rotated, center]);

  function roadRow(label: string, road: RoadOptions, change: (r: RoadOptions) => void) {
    return <>
      <span>{label}</span>
      {fields.map(([key, name, min, max, step]) =>
        <input key={key} aria-label={label + name} type="number" required min={min} max={max} step={step}
          className="min-w-0 rounded bg-[#11151a] border border-white/20 invalid:border-red-400 px-2 py-2 font-mono"
          value={Number.isNaN(road[key]) ? '' : road[key]}
          onChange={e => change({ ...road, [key]: e.target.valueAsNumber })} />)}
    </>;
  }

  return <dialog ref={dialog} aria-labelledby="intersection-title" onCancel={onClose}
    onKeyDown={e => e.stopPropagation()}
    className="m-auto w-[790px] max-w-[95vw] rounded-md border border-white/15 bg-[#20242b] text-slate-100 backdrop:bg-black/65 shadow-xl">
    <form onSubmit={e => {
      e.preventDefault();
      if (!plan) return;
      if (count && !append && !confirm) setConfirm(true);
      else onApply(plan, append);
    }}>
      <h2 id="intersection-title" className="px-5 py-4 text-base font-semibold border-b border-white/10">設計十字路口</h2>
      <div className="grid sm:grid-cols-[1.15fr_1fr] gap-5 p-5 items-center">
        <fieldset disabled={confirm} className="min-w-0 space-y-4 disabled:opacity-60">
          <label className="flex gap-2 items-center">
            <input type="checkbox" checked={linked} onChange={e => {
              if (!e.target.checked) setNorth(east);
              setLinked(e.target.checked);
            }} />東西向與南北向使用相同尺寸
          </label>
          <div className="grid grid-cols-[auto_repeat(3,minmax(0,1fr))] items-center gap-2">
            <span />
            {fields.map(([key, name, min, max]) => <span key={key}>{name}<br/><span className="text-slate-400">{min}–{max}</span></span>)}
            {roadRow(linked ? '兩向' : '東西向', east, setEast)}
            {!linked && roadRow('南北向', north, setNorth)}
          </div>
          <p className="text-slate-400">路段長從路口邊緣算起。路幅含雙向所有車道。</p>
          <div className="border-t border-white/10 pt-4 flex gap-4 flex-wrap">
            {([['motoBox', '機車停等區'], ['arrows', '指向線'], ['title', '範本標題']] as const).map(([key, label]) =>
              <label key={key} className="flex items-center gap-1.5">
                <input type="checkbox" checked={options[key]} onChange={e => setOptions({ ...options, [key]: e.target.checked })} />{label}
              </label>)}
          </div>
          <div className="border-t border-white/10 pt-4 space-y-3">
            {!!count && <div className="flex gap-5">
              <label><input type="radio" name="operation" checked={append} onChange={() => setAppend(true)} /> 保留原圖並新增</label>
              <label><input type="radio" name="operation" checked={!append} onChange={() => setAppend(false)} /> 取代原圖</label>
            </div>}
            <label className="flex gap-2">
              <input type="checkbox" checked={automatic} onChange={e => {
                if (!e.target.checked) setManual(autoCenter);
                setAutomatic(e.target.checked);
              }} />{append ? '自動排在原圖右側' : '以原點為中心'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['x', 'y'] as const).map(axis => <label key={axis}>中心 {axis.toUpperCase()} (m)
                <input type="number" required step="any" min={-1e7} max={1e7} readOnly={automatic}
                  className="mt-1 w-full rounded p-2 bg-[#11151a] border border-white/20 read-only:opacity-60 invalid:border-red-400"
                  value={Number.isNaN(center[axis]) ? '' : center[axis]}
                  onChange={e => setManual({ ...manual, [axis]: e.target.valueAsNumber })} />
              </label>)}
              <label>逆時針角度 (°)
                <input type="number" required step="any" min={-360} max={360}
                  className="mt-1 w-full rounded p-2 bg-[#11151a] border border-white/20 invalid:border-red-400"
                  value={Number.isNaN(degrees) ? '' : degrees} onChange={e => setDegrees(e.target.valueAsNumber)} />
              </label>
            </div>
          </div>
        </fieldset>
        <div className="bg-[#0f1115] rounded border border-white/10 max-w-[340px] w-full mx-auto">
          {plan ? <>
            <Preview plan={plan} existing={existing} />
            <div aria-live="polite" className="text-center py-3 border-t border-white/10">
              東西向寬 {+(2 * east.lanes * east.laneWidth).toFixed(3)} m　南北向寬 {+(2 * vertical.lanes * vertical.laneWidth).toFixed(3)} m　{plan.length} 個物件
            </div>
          </> : <p role="alert" className="aspect-square grid place-items-center text-red-300 p-6">請檢查道路尺寸與車道數。中心座標限 ±10,000,000 m，角度限 ±360°。</p>}
        </div>
      </div>
      <footer className="flex flex-wrap gap-3 items-center justify-end border-t border-white/10 px-5 py-3">
        {append && <p className="mr-auto text-slate-300">灰色為原圖，保留全部 {count} 個物件。</p>}
        {!!count && !append && <p className="mr-auto text-amber-300">將取代畫布上 {count} 個物件，可用 Ctrl+Z 復原。</p>}
        <button type="button" className="px-3 py-2 hover:bg-white/10 rounded" onClick={() => confirm ? setConfirm(false) : onClose()}>{confirm ? '返回調整' : '取消'}</button>
        <button disabled={!plan} type="submit" className="px-4 py-2 rounded bg-slate-100 text-slate-900 font-semibold disabled:opacity-40 hover:bg-white">{confirm ? '確認取代' : append ? '新增路口' : count ? '下一步' : '建立路口'}</button>
      </footer>
    </form>
  </dialog>;
}
