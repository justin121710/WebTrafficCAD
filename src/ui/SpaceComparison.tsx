import {useState} from 'react';
import {ArrowLeft,ChevronRight} from 'lucide-react';
import {bboxOf} from '../simulation/geom';
import {revisionCsv,type Revision,type RevisionRow} from '../junctionRevision';
import type {Region,SpaceInput,SpaceResult} from '../junctionSpace';
import type {Point2D as Pt} from '../types';

const button='text-xs border border-white/15 rounded-md px-2.5 py-2 hover:bg-white/10 aria-pressed:text-teal-100 aria-pressed:bg-teal-500/15 aria-pressed:border-teal-300/60 disabled:opacity-40';
const primary='bg-teal-200 rounded-md px-3 py-2 font-bold text-[#102522] hover:bg-teal-100 disabled:opacity-35';
const num=(n:number)=>String(n).padStart(2,'0');
const signed=(n:number)=>(n>0?'+':'')+n.toFixed(3);
const diff=(r:RevisionRow)=>r.lot?.outline?signed(r.lot.usable-r.beforeArea):'—';
const title=(r:RevisionRow)=>'原島 '+num(r.no);
type Mode='both'|'old'|'new';

function ChangeMap({input,result,revision,active,zoom,mode,select}:{
  input:SpaceInput;result:SpaceResult;revision:Revision;active:RevisionRow;zoom:boolean;mode:Mode;select:(row:RevisionRow)=>void;
}) {
  const {rows}=revision;
  const focus=zoom?[...active.before,...(active.lot?.outline??[])]:[...input.settings.boundary,...rows.flatMap(r=>r.before)];
  const {minX,minY,maxX,maxY}=bboxOf(focus);
  const w=920,h=620,z=Math.min((w-100)/(maxX-minX+0.04),(h-84)/(maxY-minY+0.04));
  const sx=(x:number)=>w/2+(x-(maxX+minX)/2)*z,sy=(y:number)=>h/2-(y-(maxY+minY)/2)*z;
  const path=(r:Region)=>r.map(points=>'M'+points.map(p=>sx(p.x).toFixed(2)+' '+sy(p.y).toFixed(2)).join('L')+'Z').join('');
  const layer=(regions:Region[],color:string)=><g fill={color} fillRule="evenodd">{regions.map((r,i)=><path key={i} d={path(r)}/>)}</g>;
  const scale=[0.001,0.005,0.01,0.05,0.1,0.2,0.5,1,2,5,10,20,50,100,200,500,1000,2000].filter(n=>n*z<140).at(-1)??0.001;
  const pin=(r:RevisionRow):Pt=>{
    if(r.lot?.room)return r.lot.room.center;
    const b=bboxOf(r.before);return {x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2};
  };
  return <div className="relative bg-[#0e1821] rounded-lg border border-white/15 overflow-hidden" id="change-map">
    <svg className="block w-full" viewBox={'0 0 '+w+' '+h} role="img" aria-label="曲線島新舊輪廓與本次車流對照">
      <path d={path([input.settings.boundary])} fill="#222f3b" stroke="#9bb5c6" strokeWidth="2" strokeDasharray="7 6"/>
      {layer(result.swept,'#274d6b')}{layer(result.buffer,'#824b3c')}{layer(result.reserved,'#495867')}{layer(result.existing,'#8491a0')}
      {layer(result.lots.filter(l=>l.placed&&!rows.some(r=>r.original.id===l.placed)&&l.outline).map(l=>[l.outline!]),'#769a98')}
      {rows.map(r=><g key={r.original.id} opacity={active===r?1:0.74} strokeLinejoin="round">
        {r.lot?.outline&&mode!=='old'&&<path d={path([r.lot.outline])} fill="#118476" stroke="#8af7df" strokeWidth="3"/>}
        {mode!=='new'&&<path d={path([r.before])} fill={mode==='old'?'#914d4a':'none'} stroke="#ffae93" strokeWidth="3.5" strokeDasharray={mode==='both'?'10 6':undefined}/>}
      </g>)}
      <g fill="white"><rect x="10" y={h-60} width="168" height="52" fill="#0e1821" opacity=".95"/>
        <text x="23" y={h-31} fontSize="21">{scale} m</text><rect x="23" y={h-22} width={scale*z} height="3"/></g>
    </svg>
    {!zoom&&rows.map(r=><button key={r.original.id} aria-label={'放大'+title(r)} onClick={()=>select(r)}
      className={'absolute rounded-full font-bold w-5 h-5 sm:w-6 sm:h-6 -translate-x-1/2 -translate-y-1/2 text-slate-950 text-[11px] hover:ring-2 ring-white '+(active===r?'ring-2 z-10 ':'')+(r.reason?'bg-amber-200':'bg-teal-200')}
      style={{left:sx(pin(r).x)*100/w+'%',top:sy(pin(r).y)*100/h+'%'}}>{num(r.no)}</button>)}
  </div>;
}

export function SpaceComparison({input,result,revision,onBack,onSave,onCsv,onFreeze}:{
  input:SpaceInput;result:SpaceResult;revision:Revision;onBack:()=>void;onSave:()=>void;onCsv:(csv:string)=>void;onFreeze:(id:string)=>void;
}) {
  const {rows,history,ready,lost}=revision;
  const [active,focus]=useState(rows[0]);
  const [zoom,magnify]=useState(false);
  const [mode,switchTo]=useState<Mode>('both');
  const [confirm,review]=useState(false);
  const blocked=rows.filter(r=>r.reason).length;
  const changes=rows.some(r=>r.was.sourceKeys?.length!==input.data.paths.length||
    input.data.paths.some((p,i)=>r.was.sourceKeys?.[i]!==p.key));
  const select=(r:RevisionRow)=>{
    focus(r);magnify(true);
    if (innerWidth<768)document.querySelector('#change-tools')?.scrollIntoView({block:'start'});
  };
  const lot=active.lot;
  const current=input.settings;
  return <>
    <div className="p-4 overflow-auto min-h-0 space-y-3" id="change-panel">
      <div className="flex flex-wrap gap-3 items-center">
        <button className={button+' inline-flex gap-1 items-center'} onClick={onBack}><ArrowLeft size={14}/>返回差集</button>
        <strong className="text-base">{history?'與前版比對':'曲線島更新對照'}</strong>
        <span className="text-slate-300">{history?'各島最近保存的前版與現況':'依目前車流試算，尚未更動圖面'}</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px rounded-lg overflow-hidden border border-white/10 bg-white/10" id="change-stats">
        {[[history?'有前版':'待更新',rows.length+' 座'],['原面積',revision.before.toFixed(3)+' m²'],
          [history?'目前面積':'更新後面積',blocked?'待檢討':revision.after.toFixed(3)+' m²'],
          ['增減',blocked?'—':signed(revision.after-revision.before)+' m²']].map(([name,val],i)=>
          <div key={name} className="bg-[#151d25] px-3 py-2">{name}<div className={'text-base font-bold '+(i===3?'text-teal-200':'')}>{val}</div></div>)}
      </div>
      {!!input.data.unavailable.length&&<p role="alert" className="text-amber-200">未納入 {input.data.unavailable.join('、')}。請先補齊車流。</p>}
      {!!blocked&&<p role="alert" className="text-amber-200">有 {blocked} 座需另行處理，整批更新已暫停。可逐座保留後重算。</p>}
      {!!lost&&<p className="text-amber-200">有 {lost} 筆原分區註記無法對回相同座標，更新後須重新判讀。對照 CSV 保留未沿用的註記。</p>}
      {changes&&<p className="text-amber-200">車流組合或順序有變，請核對是否遺漏車種或流向。</p>}
      <div className="grid md:grid-cols-[minmax(0,1.45fr)_minmax(318px,1fr)] gap-4">
        <section className="space-y-2 min-w-0">
          <div className="flex gap-1 flex-wrap" id="change-tools">
            <button className={button} aria-pressed={!zoom} onClick={()=>magnify(false)}>全路口</button>
            <button className={button} aria-pressed={zoom} onClick={()=>magnify(true)}>放大島緣</button>
            <div className="flex-1"/>
            {([['both','疊圖'],['old','原輪廓'],['new','新輪廓']] as const).map(([key,label])=>
              <button key={key} aria-pressed={mode===key} className={button} onClick={()=>switchTo(key)}>{label}</button>)}
          </div>
          <ChangeMap {...{input,result,revision,active,zoom,mode,select}}/>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span className="text-orange-200">┄ 原輪廓</span><span className="text-teal-200">━ 新輪廓</span>
            <span className="text-sky-300">■ 本次掃掠</span><span className="text-orange-300">■ 淨距帶</span>
          </div>
          <p className="text-slate-300 leading-relaxed">圖中編號沿用原島清單。新分區按位置與面積重新排序。{history?'底圖及車流依本次專案顯示。':'僅一對一且交集至少占聯集一半的島體能更新。請另查視距、行人及自行車空間。'}</p>
        </section>
        <section className="min-w-0 flex flex-col gap-2">
          <div id="change-detail" className="rounded-lg p-3 bg-[#141e27] space-y-2">
            <b className="text-sm text-teal-200">{title(active)}　→　{lot?'區域 '+num(lot.index):'待確認'}</b>
            <dl className="grid grid-cols-[auto_1fr_1fr] text-right gap-1.5">
              <dt/><dd className="text-orange-200">原輪廓</dd><dd className="text-teal-200">新輪廓</dd>
              <dt className="text-left">面積 m²</dt><dd>{active.beforeArea.toFixed(3)}</dd><dd>{lot?.outline?lot.usable.toFixed(3):'—'}</dd>
              <dt className="text-left">試放直徑 m</dt><dd>{active.beforeDiameter?.toFixed(3)??'—'}</dd><dd>{lot?.room?.diameter.toFixed(3)??'—'}</dd>
              <dt className="text-left">設定淨距 m</dt><dd>{active.was.clearance.toFixed(3)}</dd><dd>{current.gap.toFixed(3)}</dd>
              <dt className="text-left">修圓上限 m</dt><dd>{active.was.radius?.toFixed(3)??'—'}</dd><dd>{current.radius.toFixed(3)}</dd>
            </dl>
            {lot?.outline&&<p>交集占聯集 {(100*active.overlap).toFixed(1)}%　·　增減 {diff(active)} m²</p>}
            {active.reason&&<p className="text-amber-200">{active.reason}</p>}
            {!history&&<button disabled={confirm} className={button+' w-full'} onClick={()=>onFreeze(active.original.id)}>保留這座後重算</button>}
          </div>
          <div className="overflow-auto border border-white/10 rounded-lg max-h-[32dvh] md:flex-1 bg-[#151d25]" id="change-list">
            {rows.map(r=><button key={r.original.id} onClick={()=>select(r)} className={'flex items-center gap-2 w-full py-3 px-2 border-b border-white/10 '+(active===r?'bg-[#243e43]':'hover:bg-white/5')}>
              <b>{title(r)}</b><span className="text-slate-300">→ {r.lot?'區域 '+num(r.lot.index):'—'}</span>
              <span className={'ml-auto '+(r.reason?'text-amber-200':'text-teal-200')}>{r.reason?'需檢討':diff(r)+' m²'}</span><ChevronRight size={14}/>
            </button>)}
          </div>
        </section>
      </div>
    </div>
    <footer className="border-t border-white/10 p-3 flex flex-wrap gap-2 justify-end items-center">
      <button className={button+' mr-auto'} onClick={()=>onCsv(revisionCsv(input,revision))}>更新對照 CSV</button>
      {confirm&&<span role="alert" className="text-amber-200">保留物件識別碼，將目前輪廓存作前版。{lost?'有 '+lost+' 筆註記不會沿用。':''}可整批復原。</span>}
      <button className={button} onClick={()=>confirm?review(false):onBack()}>{confirm?'返回核對':'返回分區'}</button>
      {!history&&<button id="change-apply" disabled={!ready} className={primary} onClick={()=>confirm?onSave():review(true)}>
        {confirm?'確認更新島體':'更新曲線島（'+rows.length+'）'}
      </button>}
    </footer>
  </>;
}
