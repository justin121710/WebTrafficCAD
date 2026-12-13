import {useState} from 'react';
import {Check, X} from 'lucide-react';
import {incomplete,linkText,fit,fitLabels,targetDiameter,validRule,type WaitingRule} from '../waiting';
import {type AuditRow} from '../clearanceAudit';

const control='border border-white/15 hover:bg-white/10 rounded-md px-2 py-1.5 disabled:opacity-40';
const input='rounded-md px-2 py-1.5 border border-white/20 bg-[#101821] invalid:border-red-400 w-full mt-1 text-sm';
export function WaitingConditions({rule,save,editing,edit}:{
  rule?:WaitingRule;save:(r?:WaitingRule)=>void;editing:boolean;edit:(b:boolean)=>void;
}) {
  const [diameter,setDiameter]=useState('2');
  const [ring,setRing]=useState('0.2');
  const [keepCrossing,protect]=useState(true);
  const draft={diameter:+diameter,ring:+ring,keepCrossing};
  const valid=diameter!=='' && ring!=='' && validRule(draft);
  const start=()=>{
    setDiameter(String(rule?.diameter??2));setRing(String(rule?.ring??0.2));protect(rule?!!rule.keepCrossing:true);edit(true);
  };
  return <div className="bg-[#151d25] border border-white/10 rounded-lg p-3 space-y-2" id="waiting-rule">
    <div className="flex items-center gap-2">
      <b className="text-sm">{editing?'設定試放條件':rule?'專案試放條件':'僅量測輪廓'}</b>
      {editing?<button className="ml-auto text-slate-300" onClick={()=>edit(false)} aria-label="取消編輯條件"><X size={17}/></button>:
        <button className={control+' ml-auto text-teal-200'} onClick={start}>{rule?'修改條件':'設定試放條件'}</button>}
    </div>
    {editing ? <>
      <div className="grid grid-cols-2 gap-2">
        <label>淨圓直徑 (m)<input className={input} type="number" step="0.001" min={0.1} max={20} value={diameter}
          onChange={e=>setDiameter(e.target.value)}/></label>
        <label>單側留設 (m)<input className={input} type="number" step="0.001" min={0} max={5} value={ring}
          onChange={e=>setRing(e.target.value)}/></label>
      </div>
      {valid?<p className="text-teal-100">需容納 Ø {targetDiameter(draft).toFixed(3)} m{!rule?'　初始值僅供練習。':''}</p>:
        <p role="alert" className="text-amber-200">直徑 0.1 至 20 m，留設 0 至 5 m，最多三位小數。</p>}
      <label className="flex items-center gap-2"><input type="checkbox" checked={keepCrossing} className="accent-teal-300" onChange={e=>protect(e.target.checked)}/>保留行穿線全寬銜接</label>
      <p className="text-slate-300">條件適用全部島體及等候區，套用後存入專案並清除勾選。未能確認符合條件時暫停批次裁切。</p>
      <div className="flex gap-2 items-center">
        <button className={control+' flex gap-1 items-center bg-teal-200 text-[#0a2422] hover:bg-teal-100 font-bold'} disabled={!valid} onClick={()=>save(draft)}><Check size={14}/>套用試放條件</button>
        {rule && <button className={control} onClick={()=>save(undefined)}>移除條件</button>}
      </div>
    </> : rule ? <>
      <p>Ø {rule.diameter.toFixed(3)} m ＋ 兩側各 {rule.ring.toFixed(3)} m</p>
      <p className="text-teal-200">需容納 Ø {targetDiameter(rule).toFixed(3)} m　·　已納入專案</p>
      {rule.keepCrossing && <p>保留行穿線全寬銜接</p>}
    </> : <p className="text-slate-300">可設定試放淨圓和邊緣留設，排除空間不足的裁切建議。</p>}
  </div>;
}

export function WaitingDetail({row,rule,current}:{row:AuditRow;rule?:WaitingRule;current:boolean}) {
  const before=row.room, after=row.proposal?.room, room=current?before:after??before;
  if (!room) return null;
  const status=fit(room,rule);
  return <div id="waiting-detail" className="space-y-1.5">
    <div className="flex flex-wrap items-center gap-2">
      <b className="text-sm">可容納圓　Ø {room.diameter.toFixed(3)} m</b>
      {rule && status!=='uncertain' && <span className={status==='fits'?'text-teal-100':'text-amber-200'}>
        {status==='fits'?'餘裕 ':'差約 '}{Math.abs(targetDiameter(rule)-room.diameter).toFixed(3)} m</span>}
      <span className={status==='fits'?'text-teal-200':status==='measure'?'text-slate-300':'text-amber-200'}>{fitLabels[status]}</span>
    </div>
    <p className="text-slate-300">圓心 X {room.center.x.toFixed(3)}　Y {room.center.y.toFixed(3)} m
      {after && before && '　｜　現況 '+before.diameter.toFixed(3)+' → 建議 '+after.diameter.toFixed(3)+' m'}</p>
    {status==='uncertain' && <p className="text-amber-200">目前量測精度無法確認是否放得下，請放樣複核。</p>}
    {row.link && <p className={incomplete(row.link,current)?'text-amber-200':'text-slate-200'}>
      行穿線連續共邊／全寬　{linkText(row.link,current)}
    </p>}
    {incomplete(row.link) && <p className="text-amber-200">未確認全寬銜接，請核對行穿線及等候區位置。
      {row.proposal && rule?.keepCrossing && '此項暫停裁切。'}</p>}
    {row.proposal && fit(row.proposal.room,rule)!=='fits' && !!rule && <p className="text-amber-200">裁切後未確認能容納指定淨圓及留設，已暫停此項。請檢討車道配置及軌跡。</p>}
    {current && row.hits.length>0 && <p className="text-amber-200">現況有車流淨距衝突，量測僅供比較。</p>}
    <p className="text-slate-400">直徑向下取至毫米。僅量測局部輪廓，未扣除桿件、緣石及坡道。請另核對通道淨寬、等候容量與無障礙銜接。</p>
  </div>;
}
