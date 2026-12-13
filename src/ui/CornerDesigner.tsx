import { useEffect, useRef, useState } from 'react';
import { buildCorner, cornerError, cornerReport, defaultCorner, radians, type CornerParameters, type CornerPlacement } from '../threeCenter';
import type { Point2D, ThreeCenterCurveElement } from '../types';

const input = 'min-w-0 w-full bg-[#11151a] rounded border border-white/20 invalid:border-red-400 p-2 font-mono';
const button = 'rounded px-3 py-2 border border-white/15 hover:bg-white/10 disabled:opacity-40';
const colors = ['#59d9ec', '#ffc564', '#a6e78c'];
const round = (v: number) => +v.toFixed(8);

export function CornerFields({ value, change, turn }: {
  value: CornerParameters; change: (value: CornerParameters) => void; turn: number;
}) {
  function field(key: keyof CornerParameters, label: string) {
    return <input type="number" step="any" required aria-label={label} min={key.startsWith('R') ? 0.1 : 0.001}
      className={input} value={Number.isFinite(value[key]) ? value[key] : ''}
      onChange={e => change({ ...value, [key]: e.target.valueAsNumber })}/>;
  }
  const a = turn - value.angle1 - value.angle3;
  return <div className="space-y-2">
    <div className="grid grid-cols-[auto_repeat(3,minmax(0,1fr))] items-center gap-2">
      <span />
      {['入口 R1','主弧 R2','出口 R3'].map((name, i) => <span key={name} style={{ color: colors[i] }}>{name}</span>)}
      <span>半徑 m</span>{field('R1','入口半徑 R1')}{field('R2','主弧半徑 R2')}{field('R3','出口半徑 R3')}
      <span>圓心角 °</span>{field('angle1','入口圓心角')}<output className="text-center font-mono">{Number.isFinite(a) ? +a.toFixed(4) : '—'}</output>{field('angle3','出口圓心角')}
    </div>
    <button type="button" className="text-sky-300 hover:underline" disabled={!Number.isFinite(value.R2)}
      onClick={() => change({ ...value, R1: 3 * value.R2, R3: 3 * value.R2 })}>依 R2 套用 3 ∶ 1 ∶ 3</button>
  </div>;
}

function CornerPlot({ curve }: { curve: ThreeCenterCurveElement }) {
  const { pi, arcs, left } = cornerReport(curve);
  const pts = [pi, ...curve.points];
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const xmin = Math.min(...xs), ymin = Math.min(...ys), xmax = Math.max(...xs), ymax = Math.max(...ys);
  const k = Math.min(318 / (xmax - xmin), 166 / (ymax - ymin));
  const xy = (p: Point2D) => [190 + (p.x - (xmin + xmax) / 2) * k, 112 - (p.y - (ymin + ymax) / 2) * k];
  return <svg viewBox="0 0 380 224" role="img" aria-label="三段相切圓弧與切點預覽" className="w-full rounded bg-[#10151c]">
    <path d={`M${xy(curve.T1)} L${xy(pi)} L${xy(curve.T2)}`} stroke="#78899e" strokeDasharray="5 4" fill="none" />
    {arcs.map((arc, i) => <path key={i} d={`M${xy(arc.start)} A${arc.r*k} ${arc.r*k} 0 0 ${left ? 0 : 1} ${xy(arc.end)}`}
      stroke={colors[i]} strokeWidth="4" fill="none" />)}
    {[pi, curve.T1, curve.C12, curve.C23, curve.T2].map((p, i) => {
      const [x, y] = xy(p);
      const side = i === 2 || i === 3;
      const labelX = side ? x + (x > 190 ? 18 : -18) : x;
      const labelY = side ? y + 3 : y + (y < 112 ? -10 : 18);
      return <g key={i}>
        <circle cx={x} cy={y} r="3.5" fill="#11151a" stroke="white"/>
        <text x={labelX} y={labelY} fill="#dbeafe" stroke="#10151c" paintOrder="stroke" strokeWidth="3" textAnchor="middle" fontSize="11">{['PI','T1','C12','C23','T2'][i]}</text>
      </g>;
    })}
  </svg>;
}

function coordinates(curve: ThreeCenterCurveElement) {
  return { PI: curve.pIntersection, T1: curve.T1, C12: curve.C12, C23: curve.C23, T2: curve.T2, O1: curve.O1, O2: curve.O2, O3: curve.O3 };
}

function reportCsv(curve: ThreeCenterCurveElement) {
  const r = cornerReport(curve);
  return '\ufeff' + [
    ['轉向','轉向角 (°)','弧度 (rad)','總弧長 (m)','入口切距 (m)','出口切距 (m)','入口偏距 (m)','出口偏距 (m)'],
    [r.left ? '左轉' : '右轉',r.turn,r.turn * radians,r.total,r.t1,r.t2,r.offset1,r.offset3],
    ['弧段','半徑 (m)','圓心角 (°)','弧度 (rad)','弧長 (m)'],
    ...r.arcs.map((a,i) => ['R' + (i+1),a.r,a.angle/radians,a.angle,a.length]),
    ['點位','X (m)','Y (m)'], ...Object.entries(coordinates(curve)).map(([key, p]) => [key,p.x,p.y]),
  ].map(row => row.map(v => typeof v === 'number' ? round(v) : v).join(',')).join('\r\n');
}

export interface CornerDraft {
  placement: CornerPlacement;
  options: CornerParameters;
  id?: string;
}

export function newCorner(curve?: ThreeCenterCurveElement): CornerDraft {
  if (!curve) return { placement: { pi: { x: 0, y: 0 }, heading: 0, left: false, turn: 90 }, options: defaultCorner };
  const r = cornerReport(curve);
  return { id: curve.id, placement: { pi: r.pi, heading: round(r.heading), left: r.left, turn: round(r.turn) },
    options: { R1: curve.R1, R2: curve.R2, R3: curve.R3, angle1: curve.angle1 ?? round(r.arcs[0].angle / radians),
      angle3: curve.angle3 ?? round(r.arcs[2].angle / radians) } };
}

export function CornerDesigner({ initial, onPick, onClose, onApply, onExport }: {
  initial: CornerDraft; onPick: (draft: CornerDraft) => void; onClose: () => void;
  onApply: (curve: ThreeCenterCurveElement) => void; onExport: (csv: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const [placement, setPlacement] = useState(initial.placement);
  const [options, change] = useState(initial.options);
  const { pi, heading, turn, left } = placement;
  const curve = buildCorner(initial.id ?? '', placement, options);
  const report = curve && cornerReport(curve);
  const warning = cornerError(options, turn) || (!curve || [pi, ...curve.points].some(p => Math.max(Math.abs(p.x), Math.abs(p.y)) > 1e7)
    ? '請檢查入口方向與交點座標，圖面座標限 ±10,000,000 m。' : '');
  const number = (name: string, value: number, set: (v: number) => void) =>
    <label className="space-y-1 min-w-0"><span>{name}</span><input className={input} type="number" step="any" required
      value={Number.isFinite(value) ? value : ''} onChange={e => set(e.target.valueAsNumber)} /></label>;
  return <dialog ref={ref} aria-labelledby="corner-heading" onCancel={onClose} onKeyDown={e => e.stopPropagation()}
    className="m-auto w-[840px] max-w-[96vw] rounded-lg bg-[#20242b] text-slate-100 border border-white/15 shadow-xl backdrop:bg-black/60">
    <form onSubmit={e => { e.preventDefault(); if (curve && !warning) onApply(curve); }}>
      <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
        <h2 id="corner-heading" className="font-bold text-base">路口三心曲線</h2>
        <button type="button" className={button} onClick={() => onPick({ ...initial, placement, options })}>從圖面取三點</button>
      </header>
      <div className="grid md:grid-cols-2 gap-5 p-4">
        <div className="space-y-4 min-w-0">
          <div className="flex gap-2 items-center"><strong className="mr-auto">切線交點 PI</strong>
            {['右轉','左轉'].map((name, i) => <button type="button" key={name} aria-pressed={left === !!i}
              className="px-4 py-2 rounded bg-black/20 aria-pressed:bg-sky-900 aria-pressed:text-sky-100" onClick={() => setPlacement({ ...placement, left: !!i })}>{name}</button>)}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {number('交點 X (m)', pi.x, x => setPlacement({ ...placement, pi: { ...pi, x } }))}
            {number('交點 Y (m)', pi.y, y => setPlacement({ ...placement, pi: { ...pi, y } }))}
            {number('入口方向 (°)', heading, heading => setPlacement({ ...placement, heading }))}
            {number('轉向角 Δ (°)', turn, turn => setPlacement({ ...placement, turn }))}
          </div>
          <p className="text-slate-300 leading-relaxed">入口方向自正東逆時針起算。轉向角為行進方向的改變量，等於 180° 減去交點兩側的內夾角。</p>
          <CornerFields value={options} change={change} turn={turn}/>
          {warning && <p role="alert" className="p-3 bg-red-950/60 text-red-200 rounded">{warning}</p>}
          {curve && <details className="border-t border-white/10 pt-3"><summary className="cursor-pointer text-sky-200">切點與圓心座標 (m)</summary>
            <table className="w-full text-right font-mono mt-2"><thead><tr><th>點位</th><th>X</th><th>Y</th></tr></thead>
              <tbody>{Object.entries(coordinates(curve)).map(([k, pt]) => <tr key={k}><td>{k}</td><td>{pt.x.toFixed(3)}</td><td>{pt.y.toFixed(3)}</td></tr>)}</tbody></table>
          </details>}
        </div>
        <div className="min-w-0">{curve && report && !warning && <>
          <CornerPlot curve={curve}/>
          <div className="my-3 flex flex-wrap justify-between gap-2 text-sky-100">
            <strong>{left ? '左轉' : '右轉'} {+turn.toFixed(4)}° · {(turn * radians).toFixed(5)} rad</strong>
            <strong>弧長 {report.total.toFixed(3)} m</strong>
          </div>
          <table className="w-full text-right tabular-nums"><thead className="text-slate-400"><tr><th>弧段</th><th>圓心角 °</th><th>弧度 rad</th><th>弧長 m</th></tr></thead>
            <tbody>{report.arcs.map((a, i) => <tr key={i} className="border-b border-white/10"><td className="py-1.5" style={{ color: colors[i] }}>R{i + 1}</td>
              <td>{+(a.angle / radians).toFixed(4)}</td><td>{a.angle.toFixed(5)}</td><td>{a.length.toFixed(3)}</td></tr>)}</tbody>
          </table>
          <p className="mt-3">入口切距 {report.t1.toFixed(3)} m　出口切距 {report.t2.toFixed(3)} m</p>
          <p className="mt-1 text-slate-300">主弧偏距 {report.offset1.toFixed(3)} / {report.offset3.toFixed(3)} m</p>
        </>}</div>
      </div>
      <footer className="flex flex-wrap gap-2 p-4 border-t border-white/10 justify-end items-center">
        <span className="mr-auto text-slate-300">只套用曲線，請檢查與既有邊線及行穿線的銜接。</span>
        <button type="button" className={button} disabled={!!warning} onClick={() => curve && onExport(reportCsv(curve))}>計算表 CSV</button>
        <button type="button" className={button} onClick={onClose}>取消</button>
        <button disabled={!!warning} className="bg-sky-200 text-slate-950 font-semibold rounded py-2 px-4 disabled:opacity-40">{initial.id ? '更新曲線' : '加入圖面'}</button>
      </footer>
    </form>
  </dialog>;
}
