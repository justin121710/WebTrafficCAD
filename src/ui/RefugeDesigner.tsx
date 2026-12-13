import { useEffect, useMemo, useRef, useState } from 'react';
import type { IslandElement, Point2D as Pt } from '../types';
import { newId, type SimDoc } from '../simulation/model';
import type { ResultEntry } from '../simulation/store';
import { bboxOf } from '../simulation/geom';
import { DEFAULT_ISLAND_RADIUS } from '../islandCurve';
import { boundaryError, findRefuges, type RefugeResult } from '../refuge';
import { outlineCsv,compareRefuges, omittedSources, refugeDesign, replaceRefuge, sameDesign } from '../refugeDesign';
import { reviewRefuge } from '../refugeReview';
import { RefugeComparisonPanel, RefugeOverlay } from './RefugeComparison';

export interface RefugeDraft {
  example?: boolean;
  original?: IslandElement;
  doc: SimDoc;
  radius?: number;
  rolling?:boolean;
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

function CandidateMap({ boundary, result, selected, choose, current }: {
  boundary: Pt[]; result: RefugeResult; selected: number; choose: (i: number) => void; current?: Pt[];
}) {
  const b = bboxOf(current ? [...boundary, ...current] : boundary);
  const zoom = 330 / Math.max(b.maxX - b.minX, b.maxY - b.minY);
  const xy = (p: Pt) => [180 + zoom * (p.x - (b.maxX + b.minX)/2), 180 - zoom * (p.y - (b.maxY + b.minY)/2)];
  const path = (pts: Pt[]) => 'M' + pts.map(p => xy(p).join(',')).join('L') + 'Z';
  return <svg viewBox="0 0 360 360" role="img" aria-label="掃掠與候選庇護島預覽" className="w-full max-h-[43dvh] rounded bg-[#11151b]">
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
    {!!current?.length && <path d={path(current)} fill="none" stroke="#ffc876" strokeWidth="2" strokeDasharray="5 3" pointerEvents="none"/>}
  </svg>;
}

export function RefugeDesigner({ initial, onDraw, onSim, onApply, onClose, onExport }: {
  initial: RefugeDraft; onDraw: (draft: RefugeDraft) => void; onSim: () => void;
  onApply: (island: IslandElement) => void; onClose: () => void; onExport: (csv: string,outline?:boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const { entries, hidden, boundary, original, doc } = initial;
  const [previous, setPrevious] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [selected, setSelected] = useState(initial.selected);
  const [clearance, setClearance] = useState(initial.clearance);
  const [radius, setRadius] = useState(initial.radius ?? (original ? 0 : DEFAULT_ISLAND_RADIUS));
  const [rolling,setRolling]=useState(initial.rolling ?? (!original || original.refuge?.curve==='rolling-v1'));
  const [index, choose] = useState(-1);
  const [preview, setPreview] = useState<{ input: object; result: RefugeResult } | null>(null);
  const active = useMemo(() => entries.filter(e => selected.includes(e.key)), [entries, selected]);
  const input = useMemo(() => ({ boundary, clearance, radius, rolling, hulls: active.flatMap(e => e.result.hulls.map(h => h.pts)) }), [boundary, clearance, radius, rolling, active]);
  const blocking = !entries.length ? '請先在軌跡模擬完成路徑，並保持路徑可見。' :
    !active.length ? '請選擇至少一組車種與路徑。' : active.some(e => !valid(e)) ? '勾選的路徑有未完成或不可行的模擬。請修正，或取消勾選後另行檢核。' :
    !(radius >= 0 && radius <= 20) ? '請輸入 0 至 20 m 的圓角半徑。' :
    !(clearance >= 0 && clearance <= 20) ? '請輸入 0 至 20 m 的淨距。' : '';
  const invalidBoundary = boundary.length ? boundaryError(boundary) : '';
  const canCompute = !previous && boundary.length > 0 && !blocking && !invalidBoundary;
  useEffect(() => {
    choose(-1);
    setAcknowledged(false);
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
  const current = useMemo(() => original && reviewRefuge(original,doc,entries), [original,doc,entries]);
  const proposal = useMemo(() => {
    if (previous && original?.previousRefuge) return replaceRefuge(original, original.previousRefuge);
    if (!candidate) return null;
    const next = { points:candidate.points, refuge:refugeDesign(boundary,clearance,radius,entries,active,original?.refuge) };
    if (rolling) {
      next.refuge.curve='rolling-v1';
      next.refuge.rollingRadius=candidate.rollingRadius;
    }
    if (original) return replaceRefuge(original, next);
    return { ...next, type:'island', id:'', hasHatching:false, laneWidth:0, designVehicle:'passenger' } satisfies IslandElement;
  }, [candidate,previous,original,boundary,clearance,radius,rolling,entries,active]);
  const proposed = useMemo(() => proposal && reviewRefuge(proposal,doc,entries), [proposal,doc,entries]);
  const comparison = useMemo(() => current && proposed && compareRefuges(current,proposed), [current,proposed]);
  const warnings = proposed?.rows.filter(row => row.warning) ?? [];
  const omitted = original?.refuge && !previous ? omittedSources(original.refuge, active) : [];
  const unchanged = !!(original && proposal && sameDesign(original,proposal));
  const reproduced=!!(candidate && original?.refuge?.curve==='rolling-v1' && original.refuge.sources.length &&
    !original.cpLeft && !original.cpRight && rolling && original.refuge.clearance===clearance && original.refuge.radius===radius &&
    original.refuge.sourceKeys?.length===active.length && active.every((e,i)=>e.key===original.refuge!.sourceKeys![i]) &&
    candidate.points.length===original.points.length && candidate.points.every((p,i)=>
      Math.hypot(p.x-original.points[i].x,p.y-original.points[i].y)<=1e-6));
  const canApply = !!proposal && !proposed?.invalid && !unchanged && (!omitted.length || acknowledged);
  const apply = () => {
    if (canApply && proposal) onApply(original ? proposal : { ...proposal, id:newId('refuge') });
  };
  return <dialog ref={dialog} aria-labelledby="refuge-heading" onCancel={onClose} onKeyDown={e => e.stopPropagation()}
    className="m-auto w-[900px] max-w-[96vw] max-h-[94dvh] open:flex flex-col overflow-hidden rounded-lg bg-[#20242b] text-slate-100 border border-white/15 shadow-xl backdrop:bg-black/60">
    <header className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-bold mr-auto" id="refuge-heading">{original ? '重新設計庇護島' : '依車輛軌跡設計庇護島'}</h2>
      {original?.previousRefuge && <button className={button} aria-pressed={previous}
        onClick={() => setPrevious(!previous)}>{previous ? '返回重新計算' : '與前版比較'}</button>}
      {!previous && <button className={button} onClick={onSim}>軌跡模擬</button>}
    </header>
    <div key={String(previous)} className="grid md:grid-cols-2 gap-4 p-4 overflow-auto min-h-0">
      {previous && comparison ? <>
        <section className="space-y-3 min-w-0"><RefugeOverlay comparison={comparison}/></section>
        <section className="min-w-0 space-y-3">
          <RefugeComparisonPanel data={comparison} name="前版" onExport={onExport}/>
          <p className="break-all">前版建島軌跡　{comparison.proposed.island.refuge!.sources.join('、')}</p>
        </section>
      </> : <>
      <section className="space-y-2 min-w-0">
        {original && <p className="rounded bg-teal-400/10 p-2 text-teal-100">{boundary.length
          ? '使用目前軌跡重新計算。選擇候選區，比較更新前後的島形和淨距。'
          : '此島未儲存圈選範圍。請先在圖面圈選，更新後即可沿用。'}</p>}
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
        <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1">掃掠外加淨距 (m)
          <input type="number" step="any" min={0} max={20} className="block bg-black/30 w-full border border-white/20 p-2 rounded"
            value={Number.isFinite(clearance) ? clearance : ''} onChange={e => setClearance(e.target.valueAsNumber)} /></label>
        <label className="space-y-1">島頭圓角上限 (m)
          <input type="number" step="any" min={0} max={20} className="block bg-black/30 w-full border border-white/20 p-2 rounded"
            value={Number.isFinite(radius) ? radius : ''} onChange={e => setRadius(e.target.valueAsNumber)} /></label>
        </div>
        {rolling ? <p className="text-slate-300">依掃掠修圓　／　先扣車身與淨距，再沿剩餘邊界滾圓。狹窄時半徑逐次減半，設 0 保留差集原形。</p> :
          <button className={button} onClick={()=>{setRolling(true);if(!radius)setRadius(DEFAULT_ISLAND_RADIUS);}}>舊版輪廓 · 改用掃掠修圓</button>}
        {original?.refuge?.curve==='rolling-v1' && !!original.refuge.sources.length &&
          <button className={button+' w-full text-teal-200'} disabled={!result?.candidates.length}
            onClick={()=>{
              const match=result!.candidates.findIndex(c=>c.points.length===original.points.length &&
                c.points.every((p,i)=>Math.hypot(p.x-original.points[i].x,p.y-original.points[i].y)<=1e-6));
              choose(match>=0?match:0);
            }}>核對原島形</button>}
        {candidate && original?.refuge?.curve==='rolling-v1' && !!original.refuge.sources.length &&
          <div role="status" id="refuge-replay" className={'rounded p-2 '+(reproduced?'text-teal-100 bg-teal-900/40':'text-amber-100 bg-amber-900/30')}>
            {reproduced?'重算吻合 · '+candidate.points.length+' 點逐一比對，座標差不超過 0.001 mm。':'與原設計不同。請核對候選、軌跡、圓角、淨距及手動編輯。'}
          </div>}
        {!boundary.length && <p className="text-slate-300 leading-relaxed">沿路口或行穿線附近圈出可能設島的範圍。系統會扣除所有勾選的車身、後視鏡、拖車掃掠與外加淨距。</p>}
        <button className={button} disabled={!!blocking} onClick={() => onDraw({ ...initial, clearance, radius, rolling, selected, example: false })}>
          {boundary.length ? '重新圈選範圍' : '在圖面圈選範圍'}</button>
        {(blocking || invalidBoundary || result?.error) && <p role="alert" className="text-red-200">{blocking || invalidBoundary || result?.error}</p>}
        {!!omitted.length && <label id="omitted-sources" className="flex items-start gap-2 bg-red-950/50 text-red-200 p-3 rounded border border-red-300/25">
          <input type="checkbox" checked={acknowledged} onChange={ev => setAcknowledged(ev.target.checked)} />
          <span className="break-all">確認改用目前勾選的軌跡。未納入或無法核對的原組合　{omitted.join('、')}</span>
        </label>}
        {comparison && <RefugeComparisonPanel data={comparison} name="候選" onExport={onExport}/>}
        {!original && warnings.length > 0 && <div id="refuge-warnings" className="text-red-200 rounded border border-red-300/25 p-2">
          <strong>候選區與目前模擬有衝突或無法檢核</strong>
          {warnings.map(r => <p key={r.entry.key} className="break-all">{r.name}　{r.label}</p>)}
        </div>}
        <div className="text-amber-100 leading-relaxed bg-amber-900/20 border border-amber-300/20 rounded p-3 space-y-1">
          <p>只計入已勾選的完成路徑。未納入 {hidden} 條隱藏或無結果路徑、{excludedCount} 組未勾選模擬。</p>
          {!!missing.length && <p>依路徑起訖方向粗分，尚未涵蓋{missing.join('、')}。請逐一核對各進出口與適用車種。</p>}
          <p>候選輪廓仍須檢查行人等候空間、無障礙通路、自行車動線、視距及適用規範。</p>
        </div>
      </section>
      <section className="space-y-2 min-w-0">
        {result && !result.error ? <>
          <CandidateMap boundary={boundary} result={result} selected={index} choose={choose} current={current?.polygon}/>
          <div className="flex flex-wrap gap-x-3"><span className="text-orange-300">■ 掃掠與淨距</span><span className="text-teal-300">■ 候選區</span>
            {original && <span className="text-amber-200">┄ 現況輪廓</span>}<span>○ 可容納的圓</span></div>
          {result.holes > 0 && <p className="text-amber-200">{result.holes} 個區域內含掃掠孔洞，已排除。請縮小圈選範圍。</p>}
          {!result.candidates.length && <p role="status">沒有可建立的候選區。</p>}
          <div className="max-h-36 overflow-y-auto space-y-1">
            {result.candidates.map((c,i) => <button key={i} aria-pressed={index === i} onClick={() => choose(i)}
              className="w-full p-2 rounded text-left border border-white/10 hover:bg-white/5 aria-pressed:bg-teal-900">
              候選 {i+1}　{fmt(c.area)} m²　可容納圓直徑 {c.diameter} m {c.touchesBoundary ? '· 接觸圈選邊界' : '· 軌跡圍合'}
            </button>)}
          </div>
          {candidate && proposal && <button className={button+' text-teal-100'} onClick={()=>onExport(outlineCsv(proposal),true)}>輪廓座標 CSV</button>}
          {candidate?.rollingRadius && <p className="text-teal-200">實際滾圓半徑 {candidate.rollingRadius.toFixed(3)} m　·　{candidate.points.length} 個輪廓點</p>}
          <p className="text-slate-300">圓為試放結果，局部可能更窄。接觸圈選邊界的部分以手繪邊界為準。</p>
        </> : <p className="rounded bg-black/20 min-h-24 grid place-items-center text-slate-300 p-4" role="status">
          {canCompute && !result ? '正在計算掃掠聯集與候選區…' : '完成圈選後，在此挑選要保留的輪廓。'}</p>}
      </section>
      </>}
    </div>
    <footer className="flex flex-wrap items-center justify-end gap-2 px-4 py-2 border-t border-white/10">
      <div role="status" className="mr-auto w-full sm:w-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
        {proposed?.invalid ? <span className="text-red-200">輪廓無效，請檢查節點或重選。</span>
          : omitted.length && !acknowledged ? <button className="text-red-200 underline py-1"
            onClick={() => dialog.current?.querySelector('#omitted-sources')?.scrollIntoView({block:'center'})}>請核對 {omitted.length} 組原始軌跡</button>
          : unchanged ? '此候選與現況相同。' : original
          ? previous ? '換回後仍可切換。' : '更新後只保留最近一份前版。' : '建立後將以實體障礙物重新檢核軌跡。'}
        {(comparison || warnings.length > 0) && <button className={'py-1 underline ' + (warnings.length ? 'text-red-200' : 'text-teal-200')}
          onClick={() => dialog.current?.querySelector(comparison ? '#refuge-comparison' : '#refuge-warnings')?.scrollIntoView({block:'center'})}>
          {warnings.length ? '查看 ' + warnings.length + ' 組異常' : '查看差異'}
        </button>}
      </div>
      <button className={button} onClick={onClose}>取消</button>
      <button onClick={apply} disabled={!canApply} className="bg-teal-200 text-slate-950 font-semibold rounded py-2 px-4 disabled:opacity-40">
        {previous ? '換回前版' : original ? '更新庇護島' : '建立庇護島'}
      </button>
    </footer>
  </dialog>;
}
