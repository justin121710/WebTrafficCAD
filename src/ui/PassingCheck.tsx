import { useState } from 'react';
import { exampleSection,sectionKeys,validSection,widthCheck,widthFields,type CrossSection } from '../passing';
import type { ResultEntry } from '../simulation/store';

function margin(n:number) {
  const sign=n===0?'無餘裕':(n<0?'缺 ':'餘 ')+(Math.abs(n)<.005?'<0.005':Math.abs(n).toFixed(2));
  return <span className={n>0?'text-teal-200':'text-amber-200'}>{sign}</span>;
}
const fmt=(n:number)=>Number.isFinite(n)?n.toFixed(2):'—';
export function PassingCheck({value,save,active}:{value?:CrossSection;save:(v:CrossSection)=>void;active:ResultEntry[]}) {
  const [draft,edit]=useState(()=>Object.fromEntries(sectionKeys.map(k=>[k,String((value??exampleSection)[k])])));
  const v=Object.fromEntries(sectionKeys.map(k=>[k,draft[k].trim()===''?NaN:Number(draft[k])])) as CrossSection;
  const result=validSection(v)?widthCheck(v):null;
  const saved=value && sectionKeys.every(k=>value[k]===v[k]);
  return <details className="rounded-lg border border-white/15 bg-black/10 p-3 space-y-3">
    <summary className="cursor-pointer text-teal-200 font-semibold">路寬與會車試算{value?' · 已有專案斷面':''}</summary>
    <p>輸入同一處最窄斷面，單位 m。初值為窄橋假設值。已量淨寬時，已扣除的項目填 0。對向外寬應含外伸。</p>
    <div className="grid grid-cols-2 gap-2">{sectionKeys.map(k=><label key={k} className="min-w-0">{widthFields[k]}
      <input type="number" min={k==='total'||k==='opposing'?0.001:0} max="100" step="any"
        className="w-full rounded border border-white/20 bg-[#161c24] px-2 py-1 mt-1" value={draft[k]}
        onChange={e=>edit({...draft,[k]:e.target.value})}/>
    </label>)}</div>
    <div aria-live="polite">
      {!result ? <p className="text-amber-200">請輸入 0 至 100 m。總寬與對向車寬必須為正值。</p>
        : result.available<=0 ? <p className="text-amber-200">扣除固定設施、步行及分隔後已無車行空間，請核對有無重複扣除。</p>
        : <>
          <p className="text-teal-200 font-bold">車行可用寬 {fmt(result.available)} m</p>
          <div className="flex w-full h-2 my-2 rounded overflow-hidden" aria-hidden="true">
            {[v.fixed,v.walk,v.divider,result.available].map((n,i)=><div key={i} style={{width:n/v.total*100+'%',background:['#9faab5','#6fbb96','#e0ad6b','#57b5ce'][i]}}/>)}
          </div>
          <p className="text-slate-400">護欄等 ／ 步行 ／ 分隔 ／ 車行　·　合計寬度示意</p>
          <table className="w-full text-left tabular-nums mt-2">
            <thead><tr><th>本車</th><th>單車所需</th><th>會車所需</th></tr></thead>
            <tbody>{result.rows.map(r=><tr key={r.short} className="border-t border-white/10">
              <td className="py-1">{r.short}<br/>{fmt(r.W)} m</td>
              <td>{fmt(r.single)}<br/>{margin(r.soloMargin)}</td>
              <td>{fmt(r.pair)}<br/>{margin(r.pairMargin)}</td>
            </tr>)}</tbody>
          </table>
        </>}
    </div>
    <p className="text-slate-300">單車含車寬、外伸與兩側餘裕。會車另加對向車寬和兩車間距。直線放得下，仍須核對進出彎、視距與避讓點。寬度不足可能影響選路，無法證明禁行或沒有大車。</p>
    {!!active.length && <div className="max-h-36 overflow-auto space-y-1">
      <p className="text-teal-200">下方勾選路徑的全程指標，極值可能在斷面以外</p>
      {active.map(e=>{
        const m=e.result.metrics;
        return <p key={e.key}>{e.path.name} · {e.result.vehicle.short}<br/>
          {e.result.status!=='ok'||m.jackknife||m.infeasibleLength>0?'須修正軌跡':
            '前軸最小半徑 '+fmt(m.minFrontRadius)+' m ／ 最大掃掠寬 '+fmt(m.sweptWidth)+' m'}</p>;
      })}
    </div>}
    <button className="rounded bg-teal-800 px-3 py-2 disabled:bg-white/10" disabled={!result||saved}
      onClick={()=>save(v)}>{saved?'已套用至專案':'套用斷面至專案'}</button>
    {!saved && <p className="text-slate-400">未套用的試算值會在關閉時捨棄。套用後請儲存專案。試算不會改動車流或鋪面。</p>}
  </details>;
}
