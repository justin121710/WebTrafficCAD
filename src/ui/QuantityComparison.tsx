import { useState } from 'react';
import { amountText, compareQuantities, comparisonCsv, Quantities } from '../quantityComparison';

interface Props {
  baseline: Quantities;
  current: Quantities;
  pinned: 'A' | 'B' | undefined;
  onPin: () => void;
  onClear: () => void;
  onExport: (csv: string) => void;
}

export function QuantityComparison({ baseline, current, pinned, onPin, onClear, onExport }: Props) {
  const [metric, setMetric] = useState<'area' | 'length'>('area');
  const data = compareQuantities(baseline, current);
  const label = pinned ? `方案 ${pinned}` : '原圖';
  const button = 'rounded border border-white/20 px-2 py-1.5 hover:bg-white/10 disabled:opacity-50';
  const row = (item: typeof data.total) => {
    const delta = amountText(item.delta[metric], true);
    return <tr key={item.key} className="border-t border-white/10">
      <td className="text-left py-1.5" title={item.name}>{item.name.split('（')[0]}</td>
      <td>{amountText(item.before[metric])}</td>
      <td>{amountText(item.after[metric])}</td>
      <td className={delta === '0.00' ? 'text-slate-500' : 'text-sky-300'}>{delta}</td>
    </tr>;
  };
  return <section aria-label="工程數量比較" className="p-3 space-y-3">
    <div className="flex gap-2">
      {([['area', '面積 m²'], ['length', '實線長度 m']] as const).map(([key, name]) =>
        <button type="button" key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}
          className={button + ' flex-1 aria-pressed:bg-white/15'}>{name}</button>)}
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-right tabular-nums whitespace-nowrap text-[11px] [&_td]:pr-1">
        <thead className="text-slate-400"><tr><th className="text-left pb-2">項目</th><th>{label}</th><th>目前方案</th><th>增減</th></tr></thead>
        <tbody>{data.rows.map(row)}</tbody>
        <tfoot className="font-bold">{row(data.total)}</tfoot>
      </table>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} onClick={onPin}>{pinned ? '交換方案' : '固定為方案 A'}</button>
      {pinned && <button type="button" className={button} onClick={onClear}>清除 {pinned}</button>}
      <button type="button" className={button + ' ml-auto'} onClick={() => onExport(comparisonCsv(data, label))}>匯出比較 CSV</button>
    </div>
    <p className="text-slate-400 leading-relaxed">
      {pinned ? `套用目前方案。關閉視窗後清除方案 ${pinned}。` : '固定方案 A 後可調整尺寸，與另一方案比較。'}
      僅統計可見圖層，虛線只計實線段，重疊處分別計量。
    </p>
  </section>;
}
