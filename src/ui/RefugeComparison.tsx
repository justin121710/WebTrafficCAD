import type { Point2D } from '../types';
import { bboxOf } from '../simulation/geom';
import { metricText, refugeComparisonCsv, type RefugeComparison } from '../refugeDesign';

export function RefugeOverlay({ comparison }: { comparison: RefugeComparison }) {
  const { current, proposed } = comparison;
  const b = bboxOf([...current.polygon, ...proposed.polygon]);
  const zoom = 300 / Math.max(0.01, b.maxX - b.minX, b.maxY - b.minY);
  const path = (pts: Point2D[]) => pts.length ? 'M' + pts.map(p =>
    [180 + zoom * (p.x - (b.maxX + b.minX)/2), 170 - zoom * (p.y - (b.maxY + b.minY)/2)].join(',')).join('L') + 'Z' : '';
  return <>
    <svg viewBox="0 0 360 340" role="img" aria-label="現況和前版島形套疊" className="w-full rounded bg-[#11151b]">
      <path d={path(proposed.polygon)} stroke="#80edd6" fill="#117b6b" strokeWidth="2"/>
      <path d={path(current.polygon)} stroke="#ffc876" fill="none" strokeWidth="2" strokeDasharray="5 3"/>
    </svg>
    <p className="text-teal-200">━ 前版島形　<span className="text-amber-200">┄ 現況輪廓</span></p>
    <p className="text-slate-300">換回前版會保留現況為下一次可切換的版本。車種與路徑維持目前設定。</p>
  </>;
}

export function RefugeComparisonPanel({ data, name, onExport }: {
  data: RefugeComparison; name: string; onExport: (csv: string) => void;
}) {
  const { rows, changes, current, proposed } = data;
  return <section id="refuge-comparison" aria-label="島形與淨距比較" className="rounded border border-white/15 bg-[#161d25] p-3 space-y-2">
    <div className="flex items-center justify-between gap-2">
      <strong className="text-sm">島形與淨距比較</strong>
      <button className="text-teal-200 hover:underline py-1" onClick={() => onExport(refugeComparisonCsv(data, name))}>比較表 CSV</button>
    </div>
    <table className="w-full text-right tabular-nums">
      <thead className="text-slate-400"><tr><th className="text-left">項目</th><th>現況</th><th className="text-teal-200">{name}</th><th>差額</th></tr></thead>
      <tbody>{changes.map(m => <tr className="border-b border-white/5" key={m.name}>
        <td className="py-1 text-left">{m.name}</td>
        <td>{metricText(m.from)}</td><td className="text-teal-200">{metricText(m.to)}</td>
        <td>{m.change == null ? '—' : (+m.change.toFixed(3)>0 ? '+' : '') + metricText(m.change)}</td>
      </tr>)}</tbody>
    </table>
    <p className="text-slate-300">兩案均依目前可見且完成的模擬檢核，含未勾選組合。</p>
    {!rows.length && <p className="text-amber-200">目前無可見的完整模擬。</p>}
    {!!rows.length && <div className="max-h-36 overflow-auto">
      <table className="w-full text-right tabular-nums">
        <thead className="sticky top-0 bg-[#161d25] text-slate-400"><tr><th className="text-left">路徑與車種</th><th>現況</th><th>{name}</th></tr></thead>
        <tbody>{rows.map(({from,to}) => <tr key={to.entry.key} className="border-t border-white/5">
          <td className="text-left py-1 break-all">{to.name}</td>
          {[from,to].map((r,i) => <td key={i} className={'pl-2 ' + (r.warning ? 'text-red-300' : 'text-slate-200')}>{r.label}</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
    {current.missing.length > 0 && <p className="text-amber-200 break-all">隱藏或無結果　{current.missing.join('、')}</p>}
    {proposed.unverified.length > 0 && <p className="text-amber-200 break-all">{name}未能核對　{proposed.unverified.join('、')}</p>}
  </section>;
}
