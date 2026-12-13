import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronRight, Crosshair, FileDown, LoaderCircle, ScanLine, X} from 'lucide-react';
import type {CadElement} from '../types';
import {incomplete,fit,fitLabels,type WaitingRule} from '../waiting';
import {WaitingConditions,WaitingDetail} from './WaitingSpace';
import {waitingIssue,waitingTarget,allowed,auditCsv, auditReplacements, distanceText, issueLabels, reviewSpace, type AuditInput, type AuditReport, type AuditRow} from '../clearanceAudit';
import {auditColors, auditView, drawAudit, numberOf, printableAudit} from '../auditDrawing';
import {layerKeyOf} from '../markings';

const button='px-3 py-2 border rounded-md border-white/15 hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed aria-pressed:bg-teal-300/10 aria-pressed:text-teal-200 aria-pressed:border-teal-300/50';
const primary='rounded-md px-4 py-2 font-bold text-[#0a2422] bg-teal-200 hover:bg-teal-100 disabled:opacity-35 disabled:cursor-not-allowed';
const muted='text-slate-400';
type Outcome={gap:number;report?:AuditReport;error?:string};

function useReport(input:AuditInput,gap:number) {
  const [state,setState]=useState<Outcome|null>(null);
  useEffect(()=>{
    if (!Number.isFinite(gap) || !input.paths.length && !input.elements.some(waitingTarget)) return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let worker:Worker|undefined;
    let live=true;
    const finish=(data:Omit<Outcome,'gap'>)=>{
      worker?.terminate();
      if (live) setState({...data,gap});
    };
    const fallback=()=>{
      worker?.terminate();
      timer=setTimeout(()=>{
        try {finish({report:reviewSpace(input,gap)});}
        catch(e){finish({error:e instanceof Error?e.message:'計算失敗，請檢查圖面。'});}
      },40);
    };
    try {
      worker=new Worker(new URL('../clearanceAudit.worker.ts',import.meta.url),{type:'module'});
      worker.onmessage=e=>finish(e.data);
      worker.onerror=e=>{e.preventDefault();fallback();};
      worker.postMessage({input,gap});
    }catch{fallback();}
    return ()=>{live=false;worker?.terminate();clearTimeout(timer);};
  },[input,gap]);
  return state?.gap===gap ? state : null;
}

function AuditMap({input,report,row,detail,showDetail,pathKey,pick,roomMode,compare}:{
  input:AuditInput;report:AuditReport;row:AuditRow;detail:boolean;showDetail:(v:boolean)=>void;
  roomMode?:'current'|'proposed';compare:(v:boolean)=>void;
  pathKey?:string;pick:(r:AuditRow)=>void;
}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{drawAudit(canvas.current!,input,report,row,detail,pathKey,false,roomMode);},[input,report,row,detail,pathKey,roomMode]);
  const {xy,w,h}=auditView(report);
  return <>
    <div className="flex items-center gap-1.5">
      {roomMode ? <>
        <strong className="mr-auto text-[13px]">等候空間試放</strong>
        <button className={button} aria-pressed={roomMode==='current'} onClick={()=>compare(true)}>現況</button>
        <button className={button} disabled={!row.proposal} aria-pressed={roomMode==='proposed'} onClick={()=>compare(false)}>裁切後</button>
      </> : <>
      <strong className="mr-auto text-[13px]">{detail ? '局部套疊' : '衝突分布'}</strong>
      <button className={button} aria-pressed={!detail} onClick={()=>showDetail(false)}>總覽</button>
      <button className={button} aria-pressed={detail} onClick={()=>showDetail(true)}>放大檢視</button></>}
    </div>
    <div className="relative w-full rounded-lg overflow-hidden border border-white/10 bg-[#111923]">
      <canvas ref={canvas} width={1100} height={672} className="w-full block" aria-label={roomMode?'等候空間試放圖':'道路實體與掃掠衝突圖'}/>
      {!detail && report.rows.filter(r=>r.kind!=='clear' && r.points.length).map(r=>{
        const pos=r.hits[0]?.at ?? r.center, at=xy(pos.x,pos.y);
        return <button key={r.id} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full text-[#0d1c29] w-6 h-6 sm:w-7 sm:h-7 text-[11px] sm:text-xs font-bold shadow-md hover:z-20 hover:ring-2 focus:z-20 focus:ring-2 ring-white aria-pressed:ring-2"
          style={{background:auditColors[r.kind],left:100*at.x/w+'%',top:100*at.y/h+'%'}}
          title={r.label+' · '+issueLabels[r.kind]} aria-pressed={row.id===r.id}
          aria-label={'檢視 '+numberOf(r)+' '+r.label} onClick={()=>pick(r)}>{numberOf(r)}</button>;
      })}
    </div>
    <div className="flex gap-x-4 gap-y-1 flex-wrap text-[11px]">
      {roomMode ? <>
        <span>◯ 可容納圓</span>
        {row.link && <><span className="text-sky-200">━ 連續共邊</span><span className="text-orange-200">━ 其餘端線</span></>}
        {report.rule && <><span className={waitingIssue(row,report.rule)&&roomMode==='proposed'?'text-orange-200':'text-slate-100'}>┄ 試放淨圓</span>{report.rule.ring>0 && <span>┈ 含邊緣留設</span>}</>}
        {roomMode==='proposed' && <span className="text-teal-200">■ 裁切後輪廓</span>}
      </> : <>
      <span className="text-sky-300">■ 車身掃掠</span>
      {detail && row.proposal ? <><span className="text-orange-200">┄ 原輪廓</span><span className="text-teal-200">■ 裁切建議</span></> :
        <><span className="text-[#ff8974]">● 侵入或接觸</span><span className="text-[#ffd078]">● 淨距不足</span></>}</>}
    </div>
  </>;
}

export function ClearanceAudit({rule,onRule,input,canDemo,projectName,hidden,onClose,onApply,onLocate,onTrace,onExport,onAction}:{
  rule?:WaitingRule;onRule:(rule?:WaitingRule)=>void;
  input:AuditInput;canDemo:boolean;projectName:string;hidden:string[];onClose:()=>void;onApply:(items:CadElement[])=>void;
  onLocate:(id:string)=>void;onTrace:(id:string,vehicle:string)=>void;
  onExport:(data:string,type:'csv'|'html')=>void;onAction:(action:'demo'|'sim')=>void;
}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [gap,setGap]=useState(input.floor);
  const [value,write]=useState(String(gap));
  const [selected,select]=useState<string[]>([]);
  const [active,choose]=useState(input.focusId??'');
  const [pathKey,trace]=useState('');
  const [detail,showDetail]=useState(!!input.focusId);
  const standalone=!input.paths.length && input.elements.some(waitingTarget);
  const [filter,show]=useState<'issues'|'all'|'checked'|'waiting'>(standalone?'waiting':'issues');
  const [editing,edit]=useState(false);
  const [current,compare]=useState(false);
  const [confirm,review]=useState(false);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  const outcome=useReport(input,gap);
  const report=useMemo(()=>outcome?.report?{...outcome.report,rule}:undefined,[outcome,rule]);
  const rows=report?.rows ?? [];
  const issues=standalone?[]:rows.filter(r=>r.kind!=='clear');
  const suggestions=issues.filter(r=>allowed(r,rule));
  const waiting=rows.filter(r=>r.waiting).sort((a,b)=>Number(waitingIssue(b,rule))-Number(waitingIssue(a,rule)));
  const flags=waiting.filter(r=>waitingIssue(r,rule));
  const blocked=flags.filter(r=>r.proposal);
  const space=filter==='waiting';
  const tab=filter==='issues' && !issues.length ? 'all' : filter;
  const list=space?waiting:tab==='checked'? rows.filter(r=>selected.includes(r.id)) : tab==='issues' ? issues : rows;
  const row=list.find(r=>r.id===active) ?? list[0] ?? issues[0] ?? rows[0];
  const roomMode=space?(current||!row?.proposal?'current':'proposed'):undefined;
  function saveRule(next?:WaitingRule) {
    onRule(next);edit(false);select([]);choose('');compare(false);review(false);
    ref.current?.querySelector('#audit-list')?.scrollTo(0,0);
  }
  function openSpace() {
    show('waiting');compare(false);choose('');trace('');review(false);
    ref.current?.querySelector('#audit-list')?.scrollTo(0,0);
  }
  const pathMap=useMemo(()=>new Map(input.paths.map(p=>[p.key,p])),[input]);
  const layers=useMemo(()=>new Map(input.elements.map(e=>[e.id,layerKeyOf(e)])),[input]);
  const hit=row?.hits.find(h=>h.key===pathKey) ?? row?.hits[0];
  const route=hit && pathMap.get(hit.key);
  const dirty=value.trim()==='' || +value!==gap;
  const invalid=value.trim()==='' || !Number.isFinite(+value) || +value<input.floor || +value>20;
  const updates=report ? auditReplacements(report,selected) : [];
  const connections=updates.filter(e=>incomplete(rows.find(r=>r.id===e.id)?.link)).length;
  const lost=rows.filter(r=>r.proposal && selected.includes(r.id)).reduce((sum,r)=>sum+r.area!-r.proposal!.area,0);

  const selectRow=(r:AuditRow)=>{
    choose(r.id);trace('');compare(false);showDetail(true);
    if (window.innerWidth<768) requestAnimationFrame(()=>{
      ref.current?.querySelector('#audit-map')?.scrollIntoView({block:'start'});
    });
    if(filter==='checked' && !selected.includes(r.id))show('issues');
  };
  function recalculate() {
    if (invalid || !dirty || editing) return;
    setGap(+value);select([]);choose('');trace('');showDetail(false);show('issues');review(false);
  }
  function toggle(r:AuditRow) {
    select(prev=>prev.includes(r.id) ? prev.filter(id=>id!==r.id) : [...prev,r.id]);
    if(filter==='checked' && selected.length===1 && selected.includes(r.id))show('issues');
    review(false);
  }
  return <dialog id="clearance-audit" aria-labelledby="audit-title" ref={ref} onCancel={onClose} onKeyDown={e=>e.stopPropagation()}
    className="m-auto w-[1120px] max-w-[97vw] max-h-[96dvh] text-[12px] tabular-nums open:flex flex-col rounded-xl border border-white/15 shadow-2xl bg-[#20262e] text-slate-100 backdrop:bg-black/65">
    <header className="flex items-center gap-3 py-3 px-4 border-b border-white/10">
      <ScanLine size={22} className="text-teal-200 shrink-0"/>
      <h2 id="audit-title" className="text-base font-semibold shrink-0">全圖淨距</h2>
      <span className="hidden sm:block truncate text-slate-400">{projectName}　／　含隱藏實體圖層</span>
      <button onClick={onClose} aria-label="關閉全圖淨距" className="ml-auto p-1 hover:text-teal-200"><X size={18}/></button>
    </header>
    <div className="overflow-auto min-h-0 p-4 space-y-3">
      {!!input.unavailable.length && <div className="rounded-md bg-amber-800/20 border border-amber-500/20 px-3 py-2 text-amber-100 break-words" role="alert">
        檢核範圍不完整，暫停裁切。請在模擬中修正或顯示下列路徑。
        <p>{input.unavailable.join('、')}</p>
        <button onClick={()=>onAction('sim')} className="underline mt-1">回到軌跡模擬</button>
      </div>}
      {!input.paths.length && !standalone ? <div className="max-w-xl mx-auto py-8 space-y-5 text-center">
        <h3 className="font-bold text-lg">先準備圖面和設計車種</h3>
        <p className="text-slate-300 leading-6">完成軌跡後，即可一次檢查建築線、人行道、分隔帶與實體島，並逐項預覽島體及行人等候區的退讓範圍。</p>
        <div className="flex gap-2 justify-center flex-wrap">
          {canDemo && <button className={primary} onClick={()=>onAction('demo')}>載入八條軌跡練習</button>}
          <button className={button} onClick={()=>onAction('sim')}>開啟軌跡模擬</button>
        </div>
      </div> : <>
        <div className="flex flex-wrap gap-3 items-center justify-between">
          {standalone ? <div className="flex gap-2 flex-wrap items-center">
            <span className="text-amber-100">僅量測島體及等候區，未檢核車流。</span>
            <button className={button} onClick={()=>onAction('sim')}>開啟軌跡模擬</button>
          </div> : <>
          <div className="flex gap-5 items-center flex-wrap" id="audit-counts">
            <span><b className="text-lg">{input.paths.length}</b> 組路徑與車種</span>
            {report && <><span><b className="text-lg">{rows.length}</b> 個實體</span>
              <span className="text-[#ff8974]"><b className="text-lg">{rows.filter(r=>r.kind==='intrusion').length}</b> 處侵入</span>
              <span className="text-[#ffd078]"><b className="text-lg">{rows.filter(r=>r.kind==='clearance').length}</b> 處不足</span>
              {rows.some(r=>r.kind==='invalid') && <span className="text-purple-200">{rows.filter(r=>r.kind==='invalid').length} 處無法檢核</span>}</>}
          </div>
          <div className="flex items-center gap-2">
            <label>要求淨距 (m)<input type="number" aria-label="要求淨距 (m)" min={input.floor} max={20} step="any" value={value}
              onKeyDown={e=>{if(e.key==='Enter')recalculate();}} onChange={e=>{write(e.target.value);review(false);}}
              className="w-20 ml-2 rounded px-2 py-1.5 border border-white/20 bg-[#141b22] invalid:border-red-400"/></label>
            <button className={button} disabled={invalid||!dirty||editing} onClick={recalculate}>重新檢核</button>
          </div></>}
        </div>
        {dirty && <div className="text-amber-200" role="alert">{invalid ? '請輸入 '+input.floor+' 至 20 m，淨距不可低於模擬設定。' : '尚未重新檢核。重算會清除本次勾選。'}</div>}
        {outcome?.error ? <p role="alert">{outcome.error}</p> : !report ?
          <div className="grid place-items-center py-16 gap-3" role="status"><LoaderCircle className="animate-spin text-teal-200"/>{standalone?'正在量測等候空間…':'正在比對車身掃掠與實體邊界…'}</div> :
          !row ? <div className="text-center py-12">圖面沒有可供檢核的實體，請先建立建築線、人行道或島體。</div> :
          <div className="grid md:grid-cols-[minmax(292px,0.76fr)_minmax(0,1.24fr)] gap-4">
            <section className="flex flex-col gap-2 min-w-0">
              {input.focusId && <div className="rounded-lg bg-teal-950/50 border border-teal-200/20 p-3 text-teal-50 leading-relaxed" id="curve-lesson">
                <b className="text-[14px]">曲線庇護島　／　重算練習</b>
                <p>① 主次道路、固定建築線、退縮 6.5 m。已載入八條小客車軌跡。</p>
                <p>② 查看 10 號島頭。勾選它並按「套用建議」，確認後另存專案。</p>
                <p>③ 重開後在「全圖淨距 → 全部」定位 10 號，再選「重新設計庇護島 → 核對原島形」。</p>
              </div>}
              {!standalone && <div className="flex flex-wrap gap-1">
                <button className={button} disabled={editing||!issues.length} onClick={()=>show('issues')} aria-pressed={tab==='issues'}>待處理 {issues.length}</button>
                <button className={button} disabled={editing} onClick={()=>show('all')} aria-pressed={tab==='all'}>全部 {rows.length}</button>
                <button className={button} disabled={editing||!selected.length} onClick={()=>show('checked')} aria-pressed={tab==='checked'}>已選 {selected.length}</button>
              </div>}
              {!!waiting.length && <button id="waiting-tab" className={button+' flex items-center gap-2'} aria-pressed={space} onClick={openSpace}>
                <b>等候空間 {waiting.length}</b>
                <span className={'ml-auto '+(flags.length?'text-amber-200':'text-slate-300')}>{flags.length?flags.length+' 處需檢討':rule?'均可放入':'試放淨圓'}</span>
                {!space && <ChevronRight size={14}/>}
              </button>}
              {space && <WaitingConditions rule={rule} save={saveRule} editing={editing} edit={v=>{edit(v);review(false);}}/>}
              {blocked.length>0 && <p className="text-amber-200" id="waiting-blocked">依等候空間條件暫停 {blocked.length} 處裁切，仍保留輪廓供比較。</p>}
              {!issues.length && !space && <p className="text-teal-200 py-2">本次納入的實體與路徑未見淨距衝突。</p>}
              <div id="audit-list" className={'border border-white/10 overflow-auto rounded-lg max-h-[26dvh] md:flex-1 bg-[#151d25] '+(space?'md:max-h-[36dvh]':'md:max-h-[51dvh]')}>
                {list.length ? list.map(r=><div key={r.id} data-state={r.kind} className={'flex gap-2 items-center border-b border-white/10 pl-2 '+(r.id===row.id?'bg-[#243e43]':'hover:bg-white/5')}>
                  {allowed(r,rule) ? <input disabled={editing} type="checkbox" checked={selected.includes(r.id)} onChange={()=>toggle(r)}
                    aria-label={'套用 '+numberOf(r)+' '+r.label} className="accent-teal-300 w-4 h-4 shrink-0"/> : <span className="w-4 shrink-0"/>}
                  <button className="py-2.5 pr-2 flex items-center flex-1 min-w-0 gap-2 text-left" aria-pressed={row.id===r.id} onClick={()=>selectRow(r)}>
                    <span className="font-mono text-[13px]" style={{color:auditColors[r.kind]}}>{numberOf(r)}</span>
                    <span className="min-w-0 flex-1"><b className="block">{r.label}{hidden.includes(layers.get(r.id)!)?' · 隱藏':''}</b>
                      <span className="block truncate text-slate-400">{space && r.room ? 'Ø '+r.room.diameter.toFixed(3)+(r.proposal?' → '+r.proposal.room.diameter.toFixed(3):'')+' m' : r.hits.length ? pathMap.get(r.hits[0].key)?.name+(r.hits.length>1?' 等 '+r.hits.length+' 組':'') : r.id}</span></span>
                    {space && r.room ? <span className={waitingIssue(r,rule)||incomplete(r.link)?'text-amber-200':'text-teal-100'}>{incomplete(r.link)?'銜接待核':fitLabels[fit(r.proposal?.room??r.room,rule)]}</span>:
                      <span style={{color:auditColors[r.kind]}}>{r.kind==='clearance'?distanceText(r.minimum,r.required):issueLabels[r.kind]}</span>}
                    <ChevronRight size={14}/>
                  </button>
                </div>) : <p className="p-3 text-slate-400">尚未勾選裁切建議。</p>}
              </div>
              {!!suggestions.length && <button className={button+' text-teal-100'} disabled={editing} onClick={()=>{
                const all=selected.length===suggestions.length;select(all?[]:suggestions.map(r=>r.id));review(false);if(all && !space)show('issues');
              }}>{selected.length===suggestions.length?'清除勾選':'勾選全部建議（'+suggestions.length+'）'}</button>}
              {!standalone && <p className={muted+' leading-relaxed'}>檢核採本次與原設計淨距中較大值。中央等候區銜接斑馬線，須個別調整。請另核對未建模的流向、標線、視距及無障礙空間。</p>}
            </section>
            <section id="audit-map" className="space-y-2 min-w-0">
              <AuditMap {...{input,report,row,showDetail,roomMode,compare}} detail={space||detail} pathKey={hit?.key} pick={selectRow}/>
              <button className="md:hidden text-teal-200" onClick={()=>ref.current?.querySelector('#audit-list')?.scrollIntoView({block:'start'})}>↑ 返回清單</button>
              <div className="bg-[#151d25] border border-white/10 rounded-lg p-3 space-y-2" id="audit-detail">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-[14px]">{numberOf(row)}　{row.label}</b>
                  <span style={{color:auditColors[row.kind]}}>{issueLabels[row.kind]}</span>
                  <button className="ml-auto text-teal-200 flex items-center gap-1" onClick={()=>onLocate(row.id)}><Crosshair size={14}/>圖面定位</button>
                </div>
                {space && <WaitingDetail row={row} rule={rule} current={roomMode==='current'}/>}
                {!space && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div><span className={muted}>要求淨距</span><b className="block">{row.required.toFixed(3)} m</b></div>
                  <div><span className={muted}>現況淨距</span><b className="block">{row.kind==='invalid'?'—':distanceText(row.minimum,row.required)}</b></div>
                  {row.proposal && <>
                    <div><span className={muted}>建議淨距</span><b className="block text-teal-200">{distanceText(row.proposal.minimum,row.required)}</b></div>
                    <div><span className={muted}>面積減少</span><b className="block">{(row.area!-row.proposal.area).toFixed(3)} m²</b></div>
                  </>}
                </div>}
                {row.area!=null && <div>現況 {row.area.toFixed(3)} m² {row.proposal &&
                  <span className="text-teal-200"> → 建議 {row.proposal.area.toFixed(3)} m²　保留 {(100*row.proposal.area/row.area).toFixed(1)}%</span>}</div>}
                {!space && incomplete(row.link) && <p className="text-amber-200">行穿線未確認全寬銜接，請查看試放圖。</p>}
                {row.reason && <p className="text-amber-200">{row.reason}</p>}
                {!space && row.proposal?.element.type==='island' && <p className="text-teal-100">
                  依掃掠修圓　半徑上限 {row.proposal.element.refuge?.radius?.toFixed(3)} m　實際 {row.proposal.element.refuge?.rollingRadius?.toFixed(3)} m
                  　·　{row.proposal.points.length} 個輪廓點
                </p>}
                {!space && row.room && <button className="text-teal-200 underline underline-offset-4" onClick={()=>{openSpace();choose(row.id);
                    requestAnimationFrame(()=>ref.current?.querySelector('#audit-list button[aria-pressed=true]')?.scrollIntoView({block:'nearest'}));}}>
                  等候空間　Ø {row.room.diameter.toFixed(3)}{row.proposal?' → '+row.proposal.room.diameter.toFixed(3):''} m　檢視試放圖
                </button>}
                {!space && route && hit && <div className="flex gap-2 items-center flex-wrap">
                  <select aria-label="衝突車輛與路徑" className="bg-[#1b2934] max-w-full rounded px-2 py-1 border border-white/15"
                    value={route.key} onChange={e=>{trace(e.target.value);showDetail(true);}}>
                    {row.hits.map(h=><option key={h.key} value={h.key}>{pathMap.get(h.key)!.name} · {pathMap.get(h.key)!.vehicle}</option>)}
                  </select>
                  {hit.firstStation!=null && <span className={muted}>首處距起點約 {hit.firstStation.toFixed(2)} m</span>}
                  <button className="text-sky-200 ml-auto" onClick={()=>onTrace(route.pathId,route.vehicleId)}>查看軌跡 ↗</button>
                </div>}
              </div>
            </section>
          </div>}
      </>}
      {confirm && !!updates.length && <div id="audit-confirm" className="bg-amber-900/25 text-amber-100 p-3 border border-amber-500/30 rounded-md" role="alert">
        將更新 {updates.length} 個實體，合計減少 {lost.toFixed(3)} m²，尚有 {issues.length-updates.length} 處待處理。{rule?'等候空間已依專案試放條件篩選。':'尚未設定等候空間試放條件。'}請先核對縮減後的行人等候空間與銜接。更新後可一次復原。
        {!!connections && <b className="block mt-1">本次選取中有 {connections} 處未確認行穿線全寬銜接。</b>}
      </div>}
    </div>
    <footer className="flex flex-wrap gap-2 justify-end items-center px-4 py-2.5 border-t border-white/10">
      {report && rows.length>0 && <div className="flex gap-2 mr-auto">
        <button className={button} disabled={dirty||editing} onClick={()=>onExport(auditCsv(input,report,projectName),'csv')}>明細 CSV</button>
        <button className={button+' flex items-center gap-1'} disabled={dirty||editing} onClick={()=>onExport(printableAudit(input,report,projectName),'html')}><FileDown size={15}/>可列印報表</button>
      </div>}
      <button className={button} onClick={()=>confirm?review(false):onClose()}>{confirm?'返回核對':'關閉'}</button>
      {!!suggestions.length && <button className={primary} disabled={!updates.length||dirty||editing} onClick={()=>{
        if(confirm)onApply(updates);
        else {review(true);requestAnimationFrame(()=>ref.current?.querySelector('#audit-confirm')?.scrollIntoView({block:'nearest'}));}
      }}>{confirm?'確認更新圖面':'套用建議（'+updates.length+'）'}</button>}
    </footer>
  </dialog>;
}
