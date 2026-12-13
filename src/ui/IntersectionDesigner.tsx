import { useEffect, useMemo, useRef, useState } from 'react';
import { templateCorner, buildCrossroadTemplate, defaultRoad, RoadOptions, validRoad } from '../templates';
import { CadElement } from '../types';
import { besideDrawing, drawingShapes, placeDrawing } from '../placement';
import { roadOverlap } from '../roadOverlap';
import { updateQuantities, Quantities } from '../quantityComparison';
import { defaultCorner, type CornerParameters } from '../threeCenter';
import { CornerFields } from './CornerDesigner';
import { presetSettings, type IntersectionPreset, type IntersectionSettings } from '../intersectionPresets';
import { IntersectionPresets } from './IntersectionPresets';
import { QuantityComparison } from './QuantityComparison';
import { LAYERS, Primitive, primitivesBounds, computeQuantities, layerKeyOf } from '../markings';
import { connectRoad, joinDrawing, roadEnds } from '../roadConnection';
import { renderPrimitives } from '../renderPrimitives';

const empty: Primitive[] = [];

function Preview({ plan, existing, overlaps }: { plan: CadElement[]; existing: Primitive[]; overlaps: Primitive[] }) {
  const [focus, setFocus] = useState(false);
  const zoomed = focus && overlaps.length > 0;
  const warnings = Object.values(LAYERS).filter(layer => overlaps.some(shape => shape.layer === layer.name));
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const shapes = drawingShapes(plan);
    const { minX, maxX, minY, maxY } = primitivesBounds(zoomed ? overlaps : [...existing, ...shapes]);
    const zoom = 752 / Math.max(12, maxX - minX, maxY - minY);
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
    renderPrimitives(ctx, overlaps, view);
  }, [plan, existing, overlaps, zoomed]);
  return <>
    <canvas ref={canvas} width={800} height={800} className="w-full" aria-label="十字路口平面預覽" />
    {warnings.length > 0 && <div className="bg-red-950/50 px-3 py-2 space-y-1 border-t border-red-400/30">
      <div className="flex items-center justify-between gap-1">
        <strong role="status" className="text-red-200">新路幅與 {warnings.length} 個既有圖層重疊</strong>
        <button type="button" className="px-2 py-1 rounded border border-white/20 hover:bg-white/10"
          onClick={() => setFocus(!focus)}>{zoomed ? '顯示全圖' : '放大重疊處'}</button>
      </div>
      <p className="text-red-100 leading-relaxed">紅色標示{warnings.map(layer => layer.desc).join('、')}。請確認是否保留交會。</p>
    </div>}
  </>;
}

const fields = [
  ['lanes', '單向車道數', 1, 6, 1],
  ['laneWidth', '車道寬 (m)', 2.5, 5, 'any'],
  ['armLength', '路段長 (m)', 32, 300, 'any'],
] as const;

export function IntersectionDesigner({ presets, onPresetsChange, elements, hiddenLayers, onExport, onClose, onApply }: {
  presets: IntersectionPreset[]; onPresetsChange: (items: IntersectionPreset[]) => void;
  hiddenLayers: string[]; onExport: (csv: string) => void;
  elements: CadElement[]; onClose: () => void; onApply: (plan: CadElement[], append: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const [customEast, setEast] = useState(defaultRoad);
  const [north, setNorth] = useState(defaultRoad);
  const [linked, setLinked] = useState(true);
  const [options, setOptions] = useState({ motoBox: true, arrows: true, title: true });
  const [corner, setCorner] = useState<CornerParameters | undefined>();
  const [confirm, setConfirm] = useState(false);

  const count = elements.length;
  const [append, setAppend] = useState(count > 0);
  const [automatic, setAutomatic] = useState(true);
  const [manual, setManual] = useState({ x: 0, y: 0 });
  const [degrees, setDegrees] = useState(0);
  const ends = useMemo(() => roadEnds(elements), [elements]);
  const [roadId, setRoadId] = useState('');
  const [gap, setGap] = useState(0);
  const source = append ? ends.find(e => e.axis.id === roadId) : undefined;
  const east = useMemo(() => source
    ? { ...customEast, lanes: source.lanes, laneWidth: source.laneWidth } : customEast, [source, customEast]);
  const vertical = linked ? east : north;
  const existing = useMemo(() => {
    if (!append) return empty;
    const joined = new Set(source?.lines.map(el => el.id));
    return drawingShapes(elements.filter(el => !joined.has(el.id)));
  }, [append, elements, source]);
  const dimensions = useMemo(() => ({ ...east, northSouth: vertical, ...options, corner }), [east, vertical, options, corner]);
  const { error: cornerWarning, report } = useMemo(() => templateCorner(dimensions), [dimensions]);
  const base = useMemo(() => validRoad(east) && validRoad(vertical) && !cornerWarning
    ? buildCrossroadTemplate(dimensions) : null, [east, vertical, dimensions, cornerWarning]);

  const connection = useMemo(() => source && base ? connectRoad(source, base, gap) : null, [source, base, gap]);
  const rotated = useMemo(() => !source && base && Math.abs(degrees) <= 360
    ? placeDrawing(base, { x: 0, y: 0 }, degrees) : null, [base, degrees, source]);
  const autoCenter = useMemo(() => rotated && append
    ? besideDrawing(existing, rotated) : { x: 0, y: 0 }, [existing, rotated, append]);
  const center = connection?.center ?? (automatic ? autoCenter : manual);
  const plan = useMemo(() => source ? connection?.plan : rotated && Math.max(Math.abs(center.x), Math.abs(center.y)) <= 1e7
    ? placeDrawing(rotated, center, 0) : null, [rotated, center, source, connection]);

  const overlaps = useMemo(() => plan && existing.length
    ? roadOverlap(existing, east, vertical, center, connection?.degrees ?? degrees, source ? gap : 0, base ?? [])
    : empty, [plan, existing, east, vertical, center, connection, degrees, source, gap, base]);

  const [showQuantities, setShowQuantities] = useState(false);
  const calculate = useMemo(() => (items: CadElement[]) =>
    computeQuantities(items.filter(el => !hiddenLayers.includes(layerKeyOf(el)))), [hiddenLayers]);
  const original = useMemo(() => showQuantities ? calculate(elements) : [], [calculate, elements, showQuantities]);
  const current = useMemo(() => {
    if (!showQuantities || !plan) return [];
    const added = calculate(plan);
    return append ? updateQuantities(original, source ? calculate(source.lines) : [], added) : added;
  }, [showQuantities, plan, calculate, append, original, source]);
  const settings: IntersectionSettings = { customEast, north, linked, options, corner, append, automatic, manual, degrees, roadId, gap };
  const [pinned, setPinned] = useState<{ settings: typeof settings; rows: Quantities; name: 'A' | 'B' } | null>(null);
  function pinOrSwap() {
    setPinned({ settings, rows: current, name: pinned?.name === 'A' ? 'B' : 'A' });
    if (!pinned) return;
    restoreSettings(pinned.settings);
  }
  function loadPreset(saved: IntersectionSettings) {
    const end = ends.find(e => e.axis.id === saved.roadId);
    const stale = saved.roadId && (!end || end.lanes !== saved.customEast.lanes ||
      Math.abs(end.laneWidth - saved.customEast.laneWidth) > 1e-6);
    restoreSettings({ ...saved, append: count > 0 && saved.append,
      roadId: stale ? '' : saved.roadId, automatic: stale ? true : saved.automatic });
    if (stale) return '原銜接端點已變更，已切換為獨立放置。請重新選擇銜接路段。';
    return '已載入方案供預覽，尚未變更圖面。';
  }
  function restoreSettings(saved: IntersectionSettings) {
    setEast(saved.customEast);
    setNorth(saved.north);
    setLinked(saved.linked);
    setOptions(saved.options);
    setCorner(saved.corner);
    setAppend(saved.append);
    setAutomatic(saved.automatic);
    setManual(saved.manual);
    setDegrees(saved.degrees);
    setRoadId(saved.roadId);
    setGap(saved.gap);
  }

  function roadRow(label: string, road: RoadOptions, change: (r: RoadOptions) => void) {
    return <>
      <span>{label}</span>
      {fields.map(([key, name, min, max, step]) =>
        <input key={key} aria-label={label + name} type="number" readOnly={!!source && road === east && key !== 'armLength'} required min={min} max={max} step={step}
          className="min-w-0 rounded bg-[#11151a] border border-white/20 invalid:border-red-400 read-only:opacity-60 px-2 py-2 font-mono"
          value={source && road === east && key === 'laneWidth' ? +road[key].toFixed(6) : Number.isNaN(road[key]) ? '' : road[key]}
          onChange={e => change({ ...road, [key]: e.target.valueAsNumber })} />)}
    </>;
  }

  return <dialog ref={dialog} aria-labelledby="intersection-title" onCancel={onClose}
    onKeyDown={e => e.stopPropagation()}
    className="m-auto w-[790px] max-w-[95vw] rounded-md border border-white/15 bg-[#20242b] text-slate-100 backdrop:bg-black/65 shadow-xl">
    <IntersectionPresets presets={presets} onChange={onPresetsChange} onLoad={loadPreset}
      settings={plan ? presetSettings(settings, east, count > 0) : null} disabled={confirm} />
    <form onSubmit={e => {
      e.preventDefault();
      if (!plan) return;
      if (count && !append && !confirm) setConfirm(true);
      else if (source) onApply(joinDrawing(elements, plan), false);
      else onApply(plan, append);
    }}>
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
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={!!corner} onChange={e => setCorner(e.target.checked ? defaultCorner : undefined)} />
              四角套用三心曲線
            </label>
            {corner && <>
              <CornerFields value={corner} change={setCorner} turn={90} />
              {report && <p className="text-sky-200 leading-relaxed">
                每角弧長 {report.total.toFixed(3)} m　切距 {report.t1.toFixed(3)} / {report.t2.toFixed(3)} m<br/>
                行穿線從較遠切點以外起算，停止線與指向線隨之調整。路段終點不變。
              </p>}
            </>}
          </div>
          <div className="border-t border-white/10 pt-4 space-y-3">
            {!!count && <div className="flex gap-5">
              <label><input type="radio" name="operation" checked={append} onChange={() => setAppend(true)} /> 保留原圖並新增</label>
              <label><input type="radio" name="operation" checked={!append} onChange={() => setAppend(false)} /> 取代原圖</label>
            </div>}
            {append && ends.length > 0 && <label className="flex items-center gap-2">
              <span className="shrink-0">銜接路段</span>
              <select className="min-w-0 flex-1 rounded bg-[#11151a] border border-white/20 p-2" value={roadId}
                onChange={e => setRoadId(e.target.value)}>
                <option value="">獨立放置</option>
                {ends.map(({ axis, direction, lanes, laneWidth }) => {
                  const angle = Math.atan2(direction.y, direction.x) * 180 / Math.PI;
                  const name = ['東','東北','北','西北','西','西南','南','東南'][(Math.round(angle / 45) + 8) % 8];
                  const { x, y } = axis.points[1];
                  return <option key={axis.id} value={axis.id}>往{name} ({+x.toFixed(2)}, {+y.toFixed(2)}) · 各 {lanes} 車道 × {+laneWidth.toFixed(3)} m</option>;
                })}
              </select>
            </label>}
            {source ? <>
              <label className="flex items-center gap-2">加長路段 (m)
                <input type="number" min={0} max={1000} step="any" required value={Number.isNaN(gap) ? '' : gap}
                  className="w-24 rounded p-2 bg-[#11151a] border border-white/20 invalid:border-red-400"
                  onChange={e => setGap(e.target.valueAsNumber)} />
                <span className="text-slate-400">0–1000</span>
              </label>
              <p className="text-slate-300">沿用所選路段的車道數、寬度與方向。請檢查預覽是否與其他道路重疊。</p>
            </> : <label className="flex gap-2">
              <input type="checkbox" checked={automatic} onChange={e => {
                if (!e.target.checked) setManual(autoCenter);
                setAutomatic(e.target.checked);
              }} />{append ? '自動排在原圖右側' : '以原點為中心'}
            </label>}
            <div className="grid grid-cols-3 gap-2">
              {(['x', 'y'] as const).map(axis => <label key={axis}>中心 {axis.toUpperCase()} (m)
                <input type="number" required step="any" min={-1e7} max={1e7} readOnly={automatic || !!source}
                  className="mt-1 w-full rounded p-2 bg-[#11151a] border border-white/20 read-only:opacity-60 invalid:border-red-400"
                  value={source ? (connection ? +center[axis].toFixed(3) : '') : Number.isNaN(center[axis]) ? '' : center[axis]}
                  onChange={e => setManual({ ...manual, [axis]: e.target.valueAsNumber })} />
              </label>)}
              <label>逆時針角度 (°)
                <input type="number" required step="any" min={-360} max={360}
                  className="mt-1 w-full rounded p-2 bg-[#11151a] border border-white/20 invalid:border-red-400"
                  readOnly={!!source} value={source ? (connection ? +connection.degrees.toFixed(3) : '') : Number.isNaN(degrees) ? '' : degrees} onChange={e => setDegrees(e.target.valueAsNumber)} />
              </label>
            </div>
          </div>
        </fieldset>
        <div className="bg-[#0f1115] rounded border border-white/10 max-w-[340px] w-full mx-auto">
          <div className="flex border-b border-white/10">
            {['平面預覽', '數量比較'].map((name, i) =>
              <button key={name} type="button" aria-pressed={showQuantities === !!i} onClick={() => setShowQuantities(!!i)}
                className="flex-1 py-2 text-slate-400 aria-pressed:text-white aria-pressed:bg-white/10">{name}</button>)}
          </div>
          {plan ? showQuantities ? <>
            <fieldset disabled={confirm}><QuantityComparison baseline={pinned?.rows ?? original} current={current} pinned={pinned?.name}
              onPin={pinOrSwap} onClear={() => setPinned(null)} onExport={onExport} /></fieldset>
            {overlaps.length > 0 && <button type="button" onClick={() => setShowQuantities(false)}
              className="w-full py-2 text-red-200 bg-red-950/50">新路幅有重疊，查看平面預覽</button>}
          </> : <>
            <Preview plan={plan} existing={existing} overlaps={overlaps} />
            <div aria-live="polite" className="text-center py-3 border-t border-white/10">
              東西向寬 {+(2 * east.lanes * east.laneWidth).toFixed(3)} m　南北向寬 {+(2 * vertical.lanes * vertical.laneWidth).toFixed(3)} m　{source ? `新增 ${plan.length - source.lines.length} 個物件` : `${plan.length} 個物件`}
            </div>
          </> : <p role="alert" className="aspect-square grid place-items-center text-red-300 p-6">{cornerWarning || '請檢查道路尺寸、車道數與加長距離。中心座標限 ±10,000,000 m，角度限 ±360°。'}</p>}
        </div>
      </div>
      <footer className="flex flex-wrap gap-3 items-center justify-end border-t border-white/10 px-5 py-3">
        {source && <p className="mr-auto text-sky-300">將延伸 {source.lines.length} 條原有標線，可用 Ctrl+Z 復原。</p>}
        {append && !source && <p className="mr-auto text-slate-300">灰色為原圖，保留全部 {count} 個物件。</p>}
        {!!count && !append && <p className="mr-auto text-amber-300">將取代畫布上 {count} 個物件，可用 Ctrl+Z 復原。</p>}
        <button type="button" className="px-3 py-2 hover:bg-white/10 rounded" onClick={() => confirm ? setConfirm(false) : onClose()}>{confirm ? '返回調整' : '取消'}</button>
        <button disabled={!plan} type="submit" className="px-4 py-2 rounded bg-slate-100 text-slate-900 font-semibold disabled:opacity-40 hover:bg-white">{confirm ? '確認取代' : source ? '銜接路口' : append ? '新增路口' : count ? '下一步' : '建立路口'}</button>
      </footer>
    </form>
  </dialog>;
}
