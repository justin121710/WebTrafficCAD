import { useEffect, useMemo, useRef, useState } from 'react';
import type { IslandElement, Point2D as Pt } from '../types';
import { newId } from '../simulation/model';
import type { ResultEntry } from '../simulation/store';
import { bboxOf } from '../simulation/geom';
import { boundaryError, findRefuges, type RefugeResult } from '../refuge';

export interface RefugeDraft {
  example?: boolean;
  radius?: number;
  entries: ResultEntry[];
  selected: string[];
  boundary: Pt[];
  clearance: number;
  hidden: number;
}

const button = 'rounded border border-white/20 px-3 py-2 hover:bg-white/10 disabled:opacity-40';
const fmt = (n: number) => +n.toFixed(3);
const valid = (e: ResultEntry) => e.result.status === 'ok' && !e.result.metrics.jackknife && e.result.hulls.length > 0;
function movement(e: ResultEntry) {
  const pts = e.result.built.pts;
  const a = pts[0], b = pts[1], c = pts[pts.length - 2], d = pts[pts.length - 1];
  if (!b) return '未分類';
  const change = Math.atan2(d.y - c.y, d.x - c.x) - Math.atan2(b.y - a.y, b.x - a.x);
  const degrees = Math.atan2(Math.sin(change), Math.cos(change)) * 180 / Math.PI;
  return Math.abs(degrees) < 30 ? '直行' : Math.abs(degrees) > 150 ? '迴轉' : degrees > 0 ? '左轉' : '右轉';
}

function CandidateMap({ boundary, result, selected, choose }: {
  boundary: Pt[]; result: RefugeResult; selected: number; choose: (i: number) => void;
}) {
  const b = bboxOf(boundary);
  const zoom = 330 / Math.max(b.maxX - b.minX, b.maxY - b.minY);
  const xy = (p: Pt) => [180 + zoom * (p.x - (b.maxX + b.minX)/2), 180 - zoom * (p.y - (b.maxY + b.minY)/2)];
  const path = (pts: Pt[]) => 'M' + pts.map(p => xy(p).join(',')).join('L') + 'Z';
  return <svg viewBox="0 0 360 360" role="img" aria-label="掃掠與候選庇護島預覽" className="w-full rounded bg-[#11151b]">
    <path d={path(boundary)} stroke="#94a3b8" strokeDasharray="4 3" fill="none" />
    {result.excluded.map((poly,i) => <path key={i} d={poly.map(path).join(' ')} fillRule="evenodd" fill="#753c39" stroke="#f08f77" strokeWidth="0.6"/>)}
    {result.candidates.map((c,i) => {
      const [x,y] = xy(c.center);
      return <g key={i} onClick={() => choose(i)} className="cursor-pointer">
        <path d={path(c.points)} stroke={selected === i ? '#c8fce5' : '#45c6ba'} strokeWidth={selected === i ? 2 : 1} fill={selected === i ? '#117b6b' : '#163e41'}/>
        {selected === i && <circle cx={x} cy={y} r={c.diameter * zoom / 2} fill="none" stroke="#fef3c7" strokeDasharray="4 3"/>}
        {c.diameter * zoom > 12 && <text x={x} y={y+4} textAnchor="middle" fontSize="12" fill="white">{i+1}</text>}
      </g>;
    })}
  </svg>;
}

export function RefugeDesigner({ initial, onDraw, onSim, onApply, onClose }: {
  initial: RefugeDraft; onDraw: (draft: RefugeDraft) => void; onSim: () => void;
  onApply: (island: IslandElement) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const { entries, hidden, boundary } = initial;
  const [selected, setSelected] = useState(initial.selected);
  const [clearance, setClearance] = useState(initial.clearance);
  const [radius, setRadius] = useState(initial.radius ?? 0);
  const [index, choose] = useState(-1);
  const [preview, setPreview] = useState<{ input: object; result: RefugeResult } | null>(null);
  const active = useMemo(() => entries.filter(e => selected.includes(e.key)), [entries, selected]);
  const input = useMemo(() => ({ boundary, clearance, radius, hulls: active.flatMap(e => e.result.hulls.map(h => h.pts)) }), [boundary, clearance, radius, active]);
  const blocking = !entries.length ? '請先在軌跡模擬完成路徑，並保持路徑可見。' :
    !active.length ? '請選擇至少一組車種與路徑。' : active.some(e => !valid(e)) ? '勾選的路徑有未完成或不可行的模擬。請修正，或取消勾選後另行檢核。' :
    !(radius >= 0 && radius <= 20) ? '請輸入 0 至 20 m 的圓角半徑。' :
    !(clearance >= 0 && clearance <= 20) ? '請輸入 0 至 20 m 的淨距。' : '';
  const invalidBoundary = boundary.length ? boundaryError(boundary) : '';
  const canCompute = boundary.length > 0 && !blocking && !invalidBoundary;
  useEffect(() => {
    choose(-1);
    if (!canCompute) return;
    let worker: Worker | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const retryLocally = () => {
      worker?.terminate();
      fallback = setTimeout(() => setPreview({ input, result: findRefuges(input) }), 0);
    };
    try {
      worker = new Worker(new URL('../refuge.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<RefugeResult>) => setPreview({ input, result: event.data });
      worker.onerror = e => { e.preventDefault(); retryLocally(); };
      worker.postMessage(input);
    } catch {
      retryLocally();
    }
    return () => { clearTimeout(fallback); worker?.terminate(); };
  }, [input, canCompute]);
  const result = canCompute && preview?.input === input ? preview.result : null;
  const candidate = result?.candidates[index];
  const missing = ['直行','左轉','右轉','迴轉'].filter(t => !active.some(e => movement(e) === t));
  const excludedCount = entries.length - active.length;
  function apply() {
    if (!candidate) return;
    onApply({ type: 'island', id: newId('refuge'), points: candidate.points, hasHatching: false,
      laneWidth: 0, designVehicle: 'passenger', refuge: { clearance, radius, sourceKeys: active.map(e => e.key),
        sources: active.map(e => e.path.name + ' · ' + e.result.vehicle.name) } });
  }
  return <dialog ref={dialog} aria-labelledby="refuge-heading" onCancel={onClose} onKeyDown={e => e.stopPropagation()}
    className="m-auto w-[860px] max-w-[96vw] rounded-lg bg-[#20242b] text-slate-100 border border-white/15 shadow-xl backdrop:bg-black/60">
    <header className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
      <h2 className="text-base font-bold" id="refuge-heading">依車輛軌跡設計庇護島</h2>
      <button className={button} onClick={onSim}>軌跡模擬</button>
    </header>
    <div className="grid md:grid-cols-2 gap-4 p-4">
      <section className="space-y-3 min-w-0">
        {initial.example && <div className="p-3 rounded border border-teal-300/20 bg-teal-400/10 text-teal-100 leading-relaxed">
          <strong>範例練習</strong>　試著點選三條軌跡包圍的中央區域，再增加淨距觀察輪廓。這三條教學路徑只示範幾何計算。
        </div>}
        <strong>選擇要避開的車輛掃掠範圍</strong>
        <div className="max-h-40 overflow-y-auto divide-y divide-white/10">
          {entries.map(e => <label key={e.key} className="flex gap-2 items-center py-2">
            <input type="checkbox" checked={selected.includes(e.key)} onChange={ev =>
              setSelected(ev.target.checked ? [...selected, e.key] : selected.filter(k => k !== e.key))}/>
            <span className="flex-1 break-words">{e.path.name} · {e.result.vehicle.name}</span>
            <span className={valid(e) ? 'text-sky-200' : 'text-red-300'}>{valid(e) ? movement(e) : '結果不可用'}</span>
          </label>)}
        </div>
        <label className="flex items-center gap-2">掃掠外加淨距 (m)
          <input type="number" step="any" min={0} max={20} className="bg-black/30 w-24 border border-white/20 p-2 rounded"
            value={Number.isFinite(clearance) ? clearance : ''} onChange={e => setClearance(e.target.valueAsNumber)} /></label>
        <label className="flex items-center gap-2">島頭圓角上限 (m)
          <input type="number" step="any" min={0} max={20} className="bg-black/30 w-24 border border-white/20 p-2 rounded"
            value={Number.isFinite(radius) ? radius : ''} onChange={e => setRadius(e.target.valueAsNumber)} /></label>
        <p className="text-slate-400">0 保留原形。圓角向內收，短邊自動縮小半徑。</p>
        <p className="text-slate-300 leading-relaxed">先沿路口或行穿線附近圈出可能設島的範圍。系統會扣除所有勾選的車身、後視鏡、拖車掃掠與外加淨距。</p>
        <button className={button} disabled={!!blocking} onClick={() => onDraw({ ...initial, clearance, radius, selected, boundary: [], example: false })}>
          {boundary.length ? '重新圈選範圍' : '在圖面圈選範圍'}</button>
        {(blocking || invalidBoundary || result?.error) && <p role="alert" className="text-red-200">{blocking || invalidBoundary || result?.error}</p>}
        <div className="text-amber-100 leading-relaxed bg-amber-900/20 border border-amber-300/20 rounded p-3 space-y-1">
          <p>只計入已勾選的完成路徑。未納入 {hidden} 條隱藏或無結果路徑、{excludedCount} 組未勾選模擬。</p>
          {!!missing.length && <p>依路徑起訖方向粗分，尚未涵蓋{missing.join('、')}。請逐一核對各進出口與適用車種。</p>}
          <p>候選輪廓仍須檢查行人等候空間、無障礙通路、自行車動線、視距及適用規範。</p>
        </div>
      </section>
      <section className="space-y-2 min-w-0">
        {result && !result.error ? <>
          <CandidateMap boundary={boundary} result={result} selected={index} choose={choose}/>
          <div className="flex flex-wrap gap-x-4"><span className="text-orange-300">■ 掃掠與淨距</span><span className="text-teal-300">■ 候選區</span><span>○ 可容納的圓</span></div>
          {result.holes > 0 && <p className="text-amber-200">{result.holes} 個區域內含掃掠孔洞，已排除。請縮小圈選範圍。</p>}
          {!result.candidates.length && <p role="status">沒有可建立的候選區。</p>}
          <div className="max-h-32 overflow-y-auto space-y-1">
            {result.candidates.map((c,i) => <button key={i} aria-pressed={index === i} onClick={() => choose(i)}
              className="w-full p-2 rounded text-left border border-white/10 hover:bg-white/5 aria-pressed:bg-teal-900">
              候選 {i+1}　{fmt(c.area)} m²　可容納圓直徑 {c.diameter} m {c.touchesBoundary ? '· 接觸圈選邊界' : '· 軌跡圍合'}
            </button>)}
          </div>
          <p className="text-slate-300">圓為試放結果，局部可能更窄。接觸圈選邊界的部分以手繪邊界為準。</p>
        </> : <p className="rounded bg-black/20 min-h-24 grid place-items-center text-slate-300 p-4" role="status">
          {canCompute && !result ? '正在計算掃掠聯集與候選區…' : '完成圈選後，在此挑選要保留的輪廓。'}</p>}
      </section>
    </div>
    <footer className="flex flex-wrap items-center justify-end gap-3 px-4 py-3 border-t border-white/10">
      <span className="mr-auto text-slate-300">建立後將以實體障礙物重新檢核軌跡。</span>
      <button className={button} onClick={onClose}>取消</button>
      <button onClick={apply} disabled={!candidate} className="bg-teal-200 text-slate-950 font-semibold rounded py-2 px-4 disabled:opacity-40">建立庇護島</button>
    </footer>
  </dialog>;
}
