import {SpaceComparison} from './SpaceComparison';
import {revisionPreview,revisionPatch} from '../junctionRevision';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronRight,Layers,LoaderCircle,X} from 'lucide-react';
import {account,addLots,canPlace,junctionSpace,regionSum,spaceCsv,treatments,type Decisions,type Lot,type Region,type SpaceSettings,type SpaceInput,type SpaceResult} from '../junctionSpace';
import {bboxOf} from '../simulation/geom';
import {newId} from '../simulation/model';
import type {IslandElement,Point2D as Pt} from '../types';
import {drawingShapes} from '../placement';
import {renderPrimitives} from '../renderPrimitives';

const button='text-xs border border-white/15 rounded-md px-2.5 py-2 hover:bg-white/10 aria-pressed:text-teal-100 aria-pressed:bg-teal-500/15 aria-pressed:border-teal-300/60 disabled:opacity-40';
const primary='bg-teal-200 rounded-md px-3 py-2 font-bold text-[#102522] hover:bg-teal-100 disabled:opacity-35';
const field='border border-white/15 rounded px-2 py-1.5 bg-[#121b22] ml-1 w-[70px] invalid:border-red-400';
const fmt=(n:number)=>n>0&&n<0.005?'<0.005':n.toFixed(2);
const id=(l:Lot)=>String(l.index).padStart(2,'0');
type Result={input:SpaceInput;result?:SpaceResult;error?:string};
type View='raw'|'lots'|'detail';

function useSpace(input:SpaceInput) {
  const [value,set]=useState<Result>();
  // 已完成的 worker 可以重用同一份車流。未完成就換參數時直接中斷，避免舊結果排隊覆蓋新值。
  const idle=useRef<{worker:Worker;data:SpaceInput['data']}|null>(null);
  useEffect(()=>()=>{idle.current?.worker.terminate();idle.current=null;},[]);
  useEffect(()=>{
    if (!input.data.paths.length || !input.settings.boundary.length) return;
    let worker:Worker|undefined,timer:ReturnType<typeof setTimeout>|undefined,live=true;
    const finish=(response:Omit<Result,'input'>)=>{
      if (!live) return;
      if (worker) {
        idle.current={worker,data:input.data};
        worker.onmessage=null;worker.onerror=null;worker=undefined;
      }
      set({input,...response});
    };
    const retry=()=>{
      worker?.terminate();worker=undefined;
      timer=setTimeout(()=>{
        try {finish({result:junctionSpace(input)});}
        catch(e){finish({error:e instanceof Error?e.message:'路口差集計算失敗。'});}
      },60);
    };
    try {
      const reuse=idle.current?.data===input.data;
      if(!reuse)idle.current?.worker.terminate();
      worker=reuse?idle.current!.worker:new Worker(new URL('../junctionSpace.worker.ts',import.meta.url),{type:'module'});
      idle.current=null;
      worker.onmessage=e=>finish(e.data);
      worker.onerror=e=>{e.preventDefault();retry();};
      worker.postMessage(reuse?{settings:input.settings}:input);
    }catch {retry();}
    return ()=>{live=false;worker?.terminate();clearTimeout(timer);};
  },[input]);
  return value?.input===input?value:undefined;
}

function SpaceMap({input,result,active,view,picks,choices,select}:{
  input:SpaceInput;result:SpaceResult;active?:Lot;view:View;picks:number[];choices:Decisions;select:(l:Lot)=>void;
}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const bounds=view==='detail'&&active ? active.region[0]:input.settings.boundary;
  const {minX,minY,maxX,maxY}=bboxOf(bounds);
  const w=1000,h=734,z=Math.min((w-90)/(maxX-minX+0.5),(h-64)/(maxY-minY+0.5),400);
  const xy=(x:number,y:number)=>({x:w/2+(x-(minX+maxX)/2)*z,y:h/2-(y-(minY+maxY)/2)*z});
  useEffect(()=>{
    const ctx=canvas.current!.getContext('2d')!;
    ctx.fillStyle='#101923';ctx.fillRect(0,0,w,h);
    ctx.globalAlpha=0.38;
    renderPrimitives(ctx,drawingShapes(input.data.elements),{zoom:z,w2s:xy});
    ctx.globalAlpha=1;
    function draw(loops:Region,color:string,stroke?:string,width=1) {
      ctx.beginPath();
      for (const points of loops) {
        points.forEach(({x,y},i)=>{const p=xy(x,y);if(!i)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);});
        ctx.closePath();
      }
      ctx.fillStyle=color;ctx.fill('evenodd');
      if(stroke) {ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
    }
    draw([input.settings.boundary],view==='raw'?'#299484dd':'#192731');
    for (const r of result.swept) draw(r,'#30577a','#79bbf5',1.5);
    if(view!=='raw'){
      for (const r of result.buffer) draw(r,'#934f43');
      for (const r of result.reserved) draw(r,'#586473');
      for (const r of result.existing) draw(r,'#969da6');
      for (const lot of result.lots) {
        const focus=active===lot;
        const selected=!!lot.placed||picks.includes(lot.index);
        draw(lot.region,choices[lot.key]?'#8368a8':lot.touches?'#968052':'#dc9b3d',focus?'#fff':'#ffd59f',focus?3:1.1);
        if(lot.outline && (selected||view==='detail'&&focus))
          draw([lot.outline],selected?'#138e80':'#278477','#83ffec',focus?3:1.5);
      }
    }
    ctx.setLineDash([8,7]);draw([input.settings.boundary],'transparent','#e5f2f8',2);ctx.setLineDash([]);
    const scale=[0.2,0.5,1,2,5,10,20,50,100,200,500].filter(n=>n*z<147).at(-1)??0.2;
    ctx.fillStyle='#101924dc';ctx.fillRect(10,h-64,175,55);
    ctx.fillStyle='#f2f6fb';ctx.font='20px sans-serif';ctx.fillText(scale+' m',20,h-34);ctx.fillRect(20,h-24,scale*z,3);
  },[input,result,view,active,picks,choices]);
  return <div className="relative rounded-lg overflow-hidden border border-white/10">
    <canvas width={w} height={h} ref={canvas} className="w-full block" aria-label="全路口車身聯集與剩餘區域"/>
    {view==='lots'&&result.lots.filter(l=>l.area>1||active===l).map(l=>{
      const p=xy(l.center.x,l.center.y);
      return <button key={l.index} title={'區域 '+id(l)+'　'+fmt(l.area)+' m²'} aria-label={'檢視區域 '+id(l)}
        className={'absolute w-5 h-5 sm:w-6 sm:h-6 text-[10px] sm:text-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full font-bold shadow-md hover:ring-2 ring-white text-slate-950 '+(active===l?'ring-2 z-10 ':'')+(l.placed||picks.includes(l.index)?'bg-teal-200':choices[l.key]?'bg-violet-200':l.touches?'bg-stone-300':'bg-amber-200')}
        style={{left:p.x/w*100+'%',top:p.y/h*100+'%'}} onClick={()=>select(l)}>{id(l)}</button>;
    })}
  </div>;
}

export function JunctionSpace({initial,onClose,onDraw,onSave,onSim,onCsv,minimum}:{
  initial:SpaceInput;onClose:()=>void;onDraw:(s:SpaceSettings)=>void;onSave:(settings:SpaceSettings,items:IslandElement[],update?:boolean)=>void;
  onSim:()=>void;onCsv:(csv:string)=>void;minimum?:number;
}){
  const ref=useRef<HTMLDialogElement>(null);
  const [input,replace]=useState(initial);
  const {settings,data}=input;
  const [gap,writeGap]=useState(String(settings.gap)),[radius,writeRadius]=useState(String(settings.radius));
  const [size,setSize]=useState(String(settings.diameter??minimum??2.4));
  const [picks,choose]=useState<number[]>([]);
  const [choices,annotate]=useState<Decisions>(settings.choices??{});
  const [view,switchTo]=useState<View>('lots');
  const [filter,show]=useState<'all'|'inner'|'edge'|'open'>('inner');
  const [index,focus]=useState(0);
  const [confirm,review]=useState(false);
  const outcome=useSpace(input),result=outcome?.result;
  const lots=result?.lots??[];
  const inside=lots.filter(l=>!l.touches);
  const open=lots.filter(l=>!l.placed&&!picks.includes(l.index)&&!choices[l.key]);
  const tabs={inner:inside,edge:lots.filter(l=>l.touches),all:lots,open};
  const tab=filter==='inner'&&!inside.length?'all':filter;
  const list=tabs[tab],active=list.find(l=>l.index===index)??list[0];
  const invalid=!gap||!radius||+gap<data.floor||+gap>20||+radius<0.01||+radius>20||!Number.isFinite(+gap + +radius);
  const dirty=invalid||+gap!==settings.gap||+radius!==settings.radius;
  const validSize=size!==''&&Number.isFinite(+size)&&+size>=0.1&&+size<=20;
  const locked=dirty||!validSize||!!data.unavailable.length||!!result?.stale.length;
  const current={...settings,diameter:+size};
  const mayAdd=(l:Lot)=>canPlace(l)&&(!minimum||!!l.room&&l.room.diameter>=minimum);
  const quick=inside.filter(l=>mayAdd(l)&&validSize&&l.room!.diameter>=+size&&!choices[l.key]);
  const totals=result&&account(result,picks,choices);
  const [comparing,compare]=useState(false);
  const revision=useMemo(()=>comparing&&result?revisionPreview(input,result,choices,minimum):undefined,[comparing,result,input,choices,minimum]);
  const historyAvailable=!result?.stale.length&&data.elements.some(e=>e.type==='island'&&e.previousRefuge?.refuge.fromJunction&&
    lots.some(l=>l.placed===e.id));
  const frozen=initial.settings.built.filter(id=>!settings.built.includes(id)).length;
  const lost=Object.keys(choices).length-lots.filter(l=>!l.placed&&choices[l.key]).length;
  const matched=lots.filter(l=>l.placed).length;
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  function rerun(built=settings.built){
    if (invalid) return;
    replace({data,settings:{...settings,gap:+gap,radius:+radius,built}});
    compare(false);choose([]);focus(0);show('inner');review(false);switchTo('lots');
  }
  function select(l:Lot){
    if(!list.includes(l))show('all');
    focus(l.index);switchTo('detail');
    if(window.innerWidth<768) requestAnimationFrame(()=>ref.current?.querySelector('#space-map')?.scrollIntoView({block:'start'}));
  }
  function assign(l:Lot,value:number) {
    const next={...choices};delete next[l.key];
    if(value>0)next[l.key]=value;
    annotate(next);
    choose(prev=>value===-1?[...prev.filter(i=>i!==l.index),l.index]:prev.filter(i=>i!==l.index));review(false);
  }
  function update(){
    if(!revision?.ready||dirty||!validSize||!result)return;
    const items=revisionPatch(input,revision);
    if(!items.length)return;
    const ids=new Set([...items.map(e=>e.id),...lots.map(l=>l.placed)]);
    onSave({...current,built:settings.built.filter(id=>ids.has(id)),choices:revision.choices},items,true);
  }
  function save(){
    if(!result||locked)return;
    const items=addLots(input,result,picks,()=>newId('refuge'));
    const keep=Object.fromEntries(lots.filter(l=>choices[l.key]&&!l.placed).map(l=>[l.key,choices[l.key]]));
    const retained=new Set(lots.map(l=>l.placed));
    onSave({...current,built:[...settings.built.filter(id=>retained.has(id)),...items.map(e=>e.id)],choices:keep},items);
  }
  return <dialog ref={ref} id="junction-space" aria-labelledby="space-title" onCancel={onClose} onKeyDown={e=>e.stopPropagation()}
    className="m-auto w-[1180px] max-w-[97vw] max-h-[96dvh] text-xs tabular-nums open:flex flex-col rounded-xl border border-white/15 shadow-xl bg-[#20262e] text-slate-100 backdrop:bg-black/65">
    <header className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
      <Layers size={20} className="text-teal-200"/><h2 className="font-semibold text-base" id="space-title">全路口差集</h2>
      <span className="hidden sm:block text-slate-300">圈選整個路口　／　{data.paths.length} 組車流　／　含隱藏實體</span>
      <button className="ml-auto" onClick={onClose} aria-label="關閉全路口差集"><X size={18}/></button>
    </header>
    {revision?.rows.length&&result?<SpaceComparison input={input} result={result} revision={revision}
      onBack={()=>compare(false)} onSave={update} onCsv={onCsv}
      onFreeze={id=>rerun(settings.built.filter(k=>k!==id))}/>:<>
    <div className="p-4 overflow-auto min-h-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label>車身淨距 (m)<input type="number" className={field} min={data.floor} max={20} step="any" value={gap} onChange={e=>{writeGap(e.target.value);review(false);}}/></label>
        <label>修圓上限 (m)<input type="number" className={field} min={0.01} max={20} step="any" value={radius} onChange={e=>{writeRadius(e.target.value);review(false);}}/></label>
        <button className={button} disabled={invalid||!dirty||!settings.boundary.length} onClick={()=>rerun()}>重新計算</button>
        {historyAvailable&&<button id="change-history" className={button+' text-teal-200'} disabled={dirty} onClick={()=>compare(true)}>與前版比對</button>}
        <button className={button+' ml-auto'} disabled={invalid||!validSize||!data.paths.length} onClick={()=>onDraw({...current,gap:+gap,radius:+radius,choices})}>{settings.boundary.length?'重畫路口邊界':'圈選整個路口'}</button>
        <button className={button} onClick={onSim}>檢查車流</button>
      </div>
      {!!frozen&&<div className="text-amber-200">本次有 {frozen} 座原島按現況保留。儲存後將固定為既有島，不再連動重算。
        <button className={button+' ml-2'} disabled={invalid} onClick={()=>rerun(initial.settings.built)}>重新納入原島</button></div>}
      {dirty&&<div className="text-amber-200">{invalid?'淨距須為 '+data.floor+' 至 20 m，修圓半徑為 0.01 至 20 m。':'數值未套用，重算會清除本次勾選。'}</div>}
      {!!data.unavailable.length&&<p role="alert" className="text-amber-200">未納入 {data.unavailable.join('、')}。暫停建島，請先補齊或顯示軌跡。</p>}
      {!settings.boundary.length||!data.paths.length?
        <div className="mx-auto text-sm max-w-xl text-center leading-7 py-10">
          <strong>從整個路口開始，不必先畫島</strong>
          <p>先完成各進口與轉向的設計車種軌跡。沿路口外界和各路臂切面依序取點，按 Enter 完成閉合。差集會列出未掃掠區，再分出淨距帶、行穿線、自行車道與既有鋪面。</p>
          {!data.paths.length&&<p className="text-amber-200">目前沒有完整軌跡。</p>}
        </div>:outcome?.error?<p role="alert" className="text-amber-200">{outcome.error}</p>:!result?
        <div role="status" className="flex py-14 justify-center gap-3"><LoaderCircle className="animate-spin text-teal-200"/>正在合併所有車身掃掠、分區並複核島緣…</div>:<>
        <div id="space-counts" className="grid grid-cols-2 sm:grid-cols-5 gap-px bg-white/10 border border-white/10 rounded-lg overflow-hidden">
          {([['路口面積',result.total],['車身掃掠',regionSum(result.swept)],['未掃掠',result.raw],['淨距帶',regionSum(result.buffer)],['可檢討餘地',result.free]] as const).map(([label,val])=>
            <div className="bg-[#151d25] px-3 py-2" key={label}>{label}<div className={'text-base font-semibold '+(label==='未掃掠'?'text-teal-200':'')}>{fmt(val)} <span className="text-xs font-normal">m²</span></div></div>)}
        </div>
        {lost>0&&<p className="text-amber-200">有 {lost} 筆註記無法對回原分區。儲存後請重新判讀用途。</p>}
        {!!result.stale.length&&<div role="alert" className="rounded-md p-2 bg-amber-900/30 text-amber-100">
          有 {result.stale.length} 座島的輪廓、來源或設計條件改變。原圖保留，可檢視差異後更新。
          <button id="compare-changes" className={primary+' ml-2'} disabled={dirty||!validSize} onClick={()=>compare(true)}>比對更新</button>
          <button className={button+' ml-2'} disabled={invalid} onClick={()=>rerun([])}>保留既有島再算</button>
        </div>}
        <div className="grid md:grid-cols-[minmax(0,1.45fr)_minmax(326px,1fr)] gap-4">
          <section className="min-w-0 space-y-2" id="space-map">
            <div className="flex gap-1 flex-wrap">
              <button className={button} aria-pressed={view==='raw'} onClick={()=>switchTo('raw')}>① 未掃掠區</button>
              <button className={button} aria-pressed={view==='lots'} onClick={()=>switchTo('lots')}>② 用地分區</button>
              <button className={button} disabled={!active} aria-pressed={view==='detail'} onClick={()=>switchTo('detail')}>③ 曲線島緣</button>
            </div>
            <SpaceMap {...{input,result,active,view,picks,choices,select}}/>
            <div className="flex gap-x-3 gap-y-1 flex-wrap text-[11px]">
              <span className="text-sky-300">■ 車身聯集</span>
              {view==='raw'?<span className="text-teal-200">■ 全部未掃掠區</span>:<>
                <span className="text-orange-300">■ 淨距帶</span><span className="text-slate-300">■ 保留用途</span><span className="text-amber-200">■ 餘地</span>
                <span className="text-teal-200">■ 島形{view==='detail'?'試算':''}</span><span className="text-violet-300">■ 已註記</span>
              </>}
            </div>
            <p className="text-slate-300 leading-relaxed">未掃掠區扣除淨距帶、鋪面及行穿線 {fmt(regionSum(result.reserved))} m²、既有島與槽化區 {fmt(regionSum(result.existing))} m²，剩 {fmt(result.free)} m²。重疊只計一次。</p>
            {totals && <p className="text-slate-300 leading-relaxed" id="space-balance">
              已建及勾選 {fmt(totals.islands)}　·　修圓餘隙 {fmt(totals.gap)}　·　已註記 {fmt(totals.review)}　·　未分配 {fmt(totals.unassigned)} m²
            </p>}
          </section>
          <section className="min-w-0 flex flex-col gap-2">
            <div className="flex flex-wrap gap-1">
              {([['inner','內部'],['edge','接邊'],['open','待檢討'],['all','全部']] as const).map(([key,label])=>
                <button key={key} className={button} aria-pressed={tab===key} onClick={()=>{show(key);focus(0);switchTo('lots');}}>{label} {tabs[key].length}</button>)}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label>試放直徑 ≥<input aria-label="快選試放直徑 (m)" className={field} type="number" min={0.1} max={20} step="any" value={size} onChange={e=>{setSize(e.target.value);review(false)}}/> m</label>
              <button className={button+' flex-1 text-teal-200'} disabled={locked||!quick.length} onClick={()=>{
                choose(prev=>Array.from(new Set([...prev,...quick.map(l=>l.index)])));show('inner');review(false);switchTo('lots');
              }}>勾選內部 {quick.length} 區</button>
              {!!picks.length&&<button className={button} onClick={()=>{choose([]);review(false);}}>清除</button>}
            </div>
            {!validSize&&<p className="text-amber-200">快選直徑請輸入 0.1 至 20 m。</p>}
            {!!matched && <b className="text-teal-200" id="space-replay">重算吻合　{matched} 座已建島逐點核對完成</b>}
            <div id="space-list" className="overflow-auto border border-white/10 rounded-lg max-h-[33dvh] md:flex-1 bg-[#151d25]">
              {list.map(l=><div key={l.index} className={'border-b border-white/10 flex items-center gap-2 pl-2 '+(active===l?'bg-[#243e43]':'hover:bg-white/5')}>
                <input type="checkbox" className="w-4 h-4 shrink-0 accent-teal-300" aria-label={'建島 '+id(l)}
                  checked={!!l.placed||picks.includes(l.index)} disabled={locked||!mayAdd(l)} onChange={e=>assign(l,e.target.checked?-1:0)}/>
                <button className="flex gap-2 items-center min-w-0 flex-1 text-left py-2.5 pr-2" onClick={()=>select(l)}>
                  <b className="font-mono text-amber-200">{id(l)}</b>
                  <span className="flex-1">{fmt(l.area)} m²
                    <span className="block text-slate-400">{l.touches?'接邊':'內部'}　{l.room?'Ø '+l.room.diameter.toFixed(3)+' m':l.reason}</span></span>
                  <span className={l.placed||picks.includes(l.index)?'text-teal-200':'text-slate-300'}>{l.placed?'已重現':picks.includes(l.index)?'建島':treatments[choices[l.key]??0]}</span><ChevronRight size={14}/>
                </button>
              </div>)}
              {!list.length&&<p className="p-4">本分類沒有區域。</p>}
            </div>
            {active&&<div className="bg-[#151d25] border border-white/10 rounded-lg p-3 space-y-2" id="space-detail">
              <div className="flex gap-2 items-center flex-wrap"><b>區域 {id(active)}</b>
                <select className="rounded bg-[#25323d] border border-white/15 px-2 py-1.5 ml-auto" aria-label="區域處理方式"
                  disabled={locked||!!active.placed} value={picks.includes(active.index)||active.placed?-1:choices[active.key]??0} onChange={e=>assign(active,+e.target.value)}>
                  {treatments.map((v,i)=><option key={v} value={i}>{v}</option>)}
                  <option value={-1} disabled={!mayAdd(active)}>建立曲線島</option>
                </select>
              </div>
              {active.room?<p>修圓後 {active.usable.toFixed(3)} m²　滾圓 R {active.radius?.toFixed(3)} m　容納 Ø {active.room.diameter.toFixed(3)} m</p>:<p>{active.reason}</p>}
              {active.touches&&<p className="text-amber-200">此區接觸圈選邊界，請先核對進出口、街廓及人行道。</p>}
              {!!minimum&&active.room&&active.room.diameter<minimum&&<p className="text-amber-200">未達專案試放外徑 {minimum} m。</p>}
            </div>}
            <p className="text-slate-400 leading-relaxed">直徑僅供快選。註記不會建立鋪面或標線。請核對遺漏流向、大型車、視距、行人與自行車動線。供行人停留前須另檢核穿越動線、無障礙銜接與容量。</p>
          </section>
        </div>
      </>}
    </div>
    <footer className="border-t border-white/10 p-3 flex flex-wrap gap-2 justify-end items-center">
      {result&&<button className={button+' mr-auto'} disabled={dirty||!validSize} onClick={()=>onCsv(spaceCsv({data,settings:current},result,picks,choices))}>分區與座標 CSV</button>}
      {confirm&&<span role="alert" className="text-amber-200">{picks.length?'建立 '+picks.length+' 座曲線島。':''}{lost?'有 '+lost+' 筆註記不會沿用。':''}可整批復原。</span>}
      <button className={button} onClick={()=>confirm?review(false):onClose()}>{confirm?'返回核對':'取消'}</button>
      {result&&<button className={primary} disabled={locked} onClick={()=>(picks.length||lost||frozen)&&!confirm?review(true):save()}>
        {confirm?(picks.length?'確認建立':'確認儲存'):picks.length?'建立曲線島（'+picks.length+'）':'儲存範圍與註記'}</button>}
    </footer>
    </>}
  </dialog>;
}
