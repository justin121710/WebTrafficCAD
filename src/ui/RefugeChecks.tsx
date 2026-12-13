import { useEffect, useState } from 'react';
import { reviewRefuge, refugeReportHtml, type RefugeReview } from '../refugeReview';
import { useSimStore } from '../simulation/store';
import type { IslandElement } from '../types';

export function RefugeChecks({ island, review, projectName }: {
  island: IslandElement; review: (pathId: string, vehicleId: string) => void; projectName: string;
}) {
  const store = useSimStore();
  const doc = store.doc, entries = store.getResults();
  const [snapshot, setSnapshot] = useState<{ entries:typeof entries; report:RefugeReview } | null>(null);
  useEffect(() => {
    // 拖曳時等待節點停止移動，避免每一幀都重算所有車輛。
    const timer = setTimeout(() => setSnapshot({ entries, report:reviewRefuge(island, doc, entries) }), 150);
    return () => clearTimeout(timer);
  }, [island, entries, doc]);
  const data = snapshot?.entries === entries && snapshot.report.island === island ? snapshot.report : null;
  if (!data) return <div id="refuge-checks" role="status" className="p-2">正在檢核…</div>;
  const { required, rows, missing, unverified } = data;
  function downloadReport() {
    if (!data) return;
    const link = document.createElement('a');
    link.download = (projectName || 'WebTrafficCAD').replace(/[\\/:*?"<>|]/g, '_') + '_庇護島淨距檢核.html';
    link.href = URL.createObjectURL(new Blob([refugeReportHtml(data,projectName)], { type:'text/html;charset=utf-8' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return <div className="p-2 space-y-1" id="refuge-checks">
    <strong>現況淨距檢核　要求 {+required.toFixed(3)} m</strong>
    <p className="text-slate-400 leading-relaxed">取建島與模擬設定的較大值。點選一列查看軌跡。</p>
    {data.invalid && <p className="text-red-300">輪廓無效，請檢查重複節點或自交。</p>}
    {!rows.length && <p className="text-amber-200">未找到可檢核的軌跡。</p>}
    {missing.length > 0 && <p className="text-amber-200">另有 {missing.length} 條隱藏或無結果的路徑未檢核。</p>}
    {unverified.length > 0 && <p className="text-amber-200">未能核對的原始組合　{unverified.join('、')}</p>}
    {rows.map(r => <button key={r.entry.key} className="refuge-result w-full flex items-center gap-2 text-left p-1.5 rounded bg-white/5 hover:bg-white/10"
      onClick={() => review(r.entry.pathId,r.entry.vehicleId)}>
      <span className="flex-1">{r.name}</span><strong className={r.warning ? 'text-red-300' : 'text-teal-200'}>{r.label}</strong>
    </button>)}
    <button id="refuge-report" onClick={downloadReport} className="w-full mt-2 py-2 rounded text-teal-200 border border-teal-200/30 hover:bg-teal-200/10">下載檢核表（可列印）</button>
  </div>;
}
