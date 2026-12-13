import { PassingCheck } from './PassingCheck';
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Footprints } from 'lucide-react';
import { frontagePoints, reservedSurfaces, streetDifference, streetTypes, type StreetBrief, type WalkResult } from '../street';
import { bboxOf } from '../simulation/geom';
import { newId } from '../simulation/model';
import type { ResultEntry } from '../simulation/store';
import type { CadElement, Point2D as Pt } from '../types';
import { areaOf } from '../refuge';

const button='border rounded px-3 py-2 border-white/20 hover:bg-white/10 aria-pressed:text-teal-200 aria-pressed:bg-teal-300/10 aria-pressed:border-teal-200/60';
const field='w-full rounded border border-white/20 bg-[#161c24] text-slate-100 px-2 py-2 mt-1';
const fmt=(n:number)=>String(+n.toFixed(2));
const surface=(polys:Pt[][][])=>polys.reduce((sum,[outer,...holes])=>sum+areaOf(outer)-holes.reduce((n,r)=>n+areaOf(r),0),0);
const usable=(e:ResultEntry)=>e.result.status==='ok' && !e.result.metrics.jackknife && e.result.hulls.length>0;
function WalkMap({line,result}:{line:Pt[];result:WalkResult}) {
  const box=bboxOf([...line,...result.band]);
  const s=Math.min(460/Math.max(1,box.maxX-box.minX),310/Math.max(1,box.maxY-box.minY));
  const x=(p:Pt)=>250+(p.x-(box.minX+box.maxX)/2)*s;
  const y=(p:Pt)=>175-(p.y-(box.minY+box.maxY)/2)*s;
  const path=(pts:Pt[])=>'M'+pts.map(p=>x(p)+' '+y(p)).join(' L');
  const poly=(pts:Pt[])=>path(pts)+'Z';
  return <svg viewBox="0 0 500 350" role="img" aria-label="建築線延伸與車輛掃掠差集" className="w-full bg-[#121820] rounded">
    {!!result.band.length && <path d={poly(result.band)} stroke="#8199af" strokeDasharray="4 3" fill="#222b36"/>}
    {result.swept.map((p,i)=><path key={i} d={p.map(poly).join(' ')} fillRule="evenodd" fill="#964a42"/>)}
    {result.occupied.map((p,i)=><path key={i} d={p.map(poly).join(' ')} fillRule="evenodd" fill="#997447"/>)}
    {result.kept.map((p,i)=><path key={i} d={poly(p.points)} fill="#246457" stroke="#75e4b9"/>)}
    <path d={path(line)} stroke="#5de2fb" fill="none" strokeWidth={3}/>
    <circle cx={x(line[0])} cy={y(line[0])} r={5} fill="#5de2fb"/>
    <text x={x(line[0])>400 ? x(line[0])-44 : x(line[0])+9} y={y(line[0])-7} fill="#9befff" fontSize={13}>起點</text>
  </svg>;
}

export type StreetAction='line'|'dutch'|'sim'|'refuge'|'sample'|'walk'|'corner';
export function StreetDesigner({elements,entries,selected,hidden,brief,onBrief,onAction,onClose,canSample}:{
  elements:CadElement[];entries:ResultEntry[];selected?:string;hidden:number;brief:StreetBrief;
  onBrief:(b:StreetBrief)=>void;onAction:(a:StreetAction,items?:CadElement[],replace?:string[])=>void;onClose:()=>void;canSample:boolean;
}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  const lines=useMemo(()=>elements.filter(e=>e.type==='BuildingLine'),[elements]);
  const [id,select]=useState(selected ?? lines[0]?.id);
  const line=useMemo(()=>{const el=lines.find(e=>e.id===id) ?? lines[0];return el ? frontagePoints(el) : [];},[lines,id]);
  const currentId=id ?? lines[0]?.id;
  const [revise,replace]=useState(false);
  const old=useMemo(()=>elements.filter(e=>e.type==='Sidewalk' && e.walkSource && e.walkSource.lineId===currentId),[elements,currentId]);
  const [side,setSide]=useState<1|-1>(1);
  const [depth,setDepth]=useState(9);
  const [gap,setGap]=useState(0.3);
  const [excluded,setExcluded]=useState<string[]>([]);
  const active=useMemo(()=>entries.filter(e=>!excluded.includes(e.key)),[entries,excluded]);
  const reserved=useMemo(()=>reservedSurfaces(revise ? elements.filter(e=>!old.includes(e)) : elements),[elements,revise,old]);
  const [ack,acknowledge]=useState(false);
  const issue=!line.length ? '請先畫建築線或選擇有建築線的專案。' : !active.length ? '請先完成並選取車輛軌跡。' :
    active.some(e=>!usable(e)) ? '選取的路徑有未完成或不可行的模擬，請修正後再試。' : '';
  const result=useMemo(()=>issue ? null : streetDifference({line,side,depth,clearance:gap,reserved,
    hulls:active.flatMap(e=>e.result.hulls.map(h=>h.pts))}),[line,side,depth,gap,reserved,active,issue]);
  const caution=!!result && (!result.swept.length || active.length!==entries.length || hidden>0 || !!result.holes);
  const apply=()=>{
    if (!result?.kept.length || result.error || (caution && !ack)) return;
    onAction('walk',result.kept.map(({points})=>({type:'Sidewalk',points,id:newId('walk'),
      walkSource:{lineId:currentId!,side,depth,clearance:gap,sources:active.map(e=>e.path.name+' · '+e.result.vehicle.name)}})),revise ? old.map(e=>e.id) : undefined);
  };
  return <dialog ref={ref} onCancel={onClose} onKeyDown={e=>e.stopPropagation()} aria-labelledby="street-title"
    className="m-auto w-[1010px] max-w-[96vw] max-h-[95dvh] rounded-xl bg-[#20262e] border border-white/15 text-slate-100 open:flex flex-col backdrop:bg-black/60 shadow-xl">
    <header className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
      <Footprints className="text-teal-200"/><h2 id="street-title" className="font-semibold text-base">街道規劃</h2>
      <span className="hidden sm:block text-slate-400">道路功能　／　建築線　／　車流　／　人行道與島體</span>
      <button className="ml-auto p-1" aria-label="關閉街道規劃" onClick={onClose}><X size={18}/></button>
    </header>
    <div className="grid md:grid-cols-[1fr_1.1fr] overflow-auto min-h-0 gap-5 p-4 leading-relaxed">
      <section className="min-w-0 space-y-3">
        {canSample && <button className={button+' text-teal-200 w-full'} onClick={()=>onAction('sample')}>載入街角練習 · 建築線與三條軌跡</button>}
        <h3 className="text-sm font-bold">01　確定道路功能與沿街需求</h3>
        <label className="block">道路角色參考
          <select aria-label="道路角色參考" className={field} value={brief.role} onChange={e=>onBrief({...brief,role:Number(e.target.value)})}>
            {streetTypes.map(([name],i)=><option key={i} value={i}>{name}</option>)}
          </select>
        </label>
        <p className="text-slate-300">{streetTypes[brief.role][1]} 分類僅供比對荷蘭案例。</p>
        <label className="block">現勘與設計條件 · 隨專案儲存
          <textarea className={field} maxLength={2000} rows={2} value={brief.notes} onChange={e=>onBrief({...brief,notes:e.target.value})}
            placeholder="實測界址、沿街出入口、通學需求、速率、尖峰轉向量、設計車種…"/>
        </label>
        <h3 className="text-sm font-bold">02　界定街廓，再配置道路</h3>
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={()=>onAction('line')}>繪製建築線</button>
          <button className={button} onClick={()=>onAction('dutch')}>荷式路口配置</button>
          <button className={button} onClick={()=>onAction('corner')}>設計三心曲線</button>
        </div>
        <p className="text-slate-300">請依地籍與測量資料沿街廓依序取點。荷式範本會另建路口，示意建築線須以實測校正。檢查自行車連續性、轉彎視距和左轉排隊長度。</p>
        <h3 className="text-sm font-bold">03　以設計車種檢查各流向</h3>
        <PassingCheck value={brief.section} save={section=>onBrief({...brief,section})} active={active}/>
        <button className={button} onClick={()=>onAction('sim')}>開啟車輛軌跡模擬</button>
        <div className="max-h-40 overflow-auto space-y-1">{entries.map(e=><label key={e.key} className="flex items-center gap-2 break-all">
          <input type="checkbox" className="accent-teal-300" checked={!excluded.includes(e.key)} onChange={event=>{
            acknowledge(false);setExcluded(event.target.checked ? excluded.filter(k=>k!==e.key) : [...excluded,e.key]);
          }}/>{e.path.name} · {e.result.vehicle.name}{!usable(e) && '（需修正）'}</label>)}</div>
        <p className="text-slate-400">使用本次選取的 {active.length} 組結果，另有 {hidden} 條路徑未顯示或缺少結果。請確認公車、大型車、轉向和沿街進出。</p>
      </section>
      <section className="space-y-3 min-w-0">
        <h3 className="font-bold text-sm">04　從建築線向道路側延伸</h3>
        {!!lines.length && <select aria-label="選擇建築線" value={id} className={field} onChange={e=>{select(e.target.value);acknowledge(false);replace(false);}}>
          {lines.map((l,i)=><option key={l.id} value={l.id}>建築線 {i+1}　起點 ({fmt(frontagePoints(l)[0]?.x ?? 0)}, {fmt(frontagePoints(l)[0]?.y ?? 0)})</option>)}
        </select>}
        {!!old.length && <label className="block text-amber-100"><input type="checkbox" checked={revise} onChange={e=>{
          replace(e.target.checked);acknowledge(false);
          const past=old[0];
          if (e.target.checked && past.type==='Sidewalk' && past.walkSource) {
            setSide(past.walkSource.side);setDepth(past.walkSource.depth);setGap(past.walkSource.clearance);
          }
        }}/> 重算並取代此建築線原有的 {old.length} 塊推算鋪面，含手動修改及複製件。可復原。</label>}
        <div className="flex gap-2 flex-wrap items-center">沿繪製方向
          {([1,-1] as const).map(d=><button key={d} className={button} aria-pressed={side===d}
            onClick={()=>{setSide(d);acknowledge(false);}}>{d===1 ? '左側延伸' : '右側延伸'}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label>延伸深度 (m)<input type="number" min={0.1} max={50} step="any" className={field} value={Number.isFinite(depth)?depth:''}
            onChange={e=>{setDepth(e.target.valueAsNumber);acknowledge(false);}}/></label>
          <label>掃掠外加淨距 (m)<input type="number" min={0} max={20} step="any" className={field} value={Number.isFinite(gap)?gap:''}
            onChange={e=>{setGap(e.target.valueAsNumber);acknowledge(false);}}/></label>
        </div>
        {(issue || result?.error) && <p role="alert" className="p-3 bg-amber-700/15 text-amber-100 rounded">{issue || result?.error}</p>}
        {result && !!result.band.length && <>
          <WalkMap line={line} result={result}/>
          <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums" id="street-metrics">
            <span className="text-cyan-200">建築線</span>
            <span className="text-red-300">掃掠與淨距 {fmt(surface(result.swept))} m²</span>
            <span className="text-amber-200">既有設施 {fmt(surface(result.occupied))} m²</span>
            <b className="text-teal-200">人行道 {result.kept.length} 塊 · {fmt(result.kept.reduce((s,p)=>s+p.area,0))} m²</b>
          </div>
          <p>排除 {result.detached} 塊離開建築線或過小的區域、{result.holes} 塊帶孔區域。分離空間可另用庇護島工具評估。</p>
          {caution && <label className="flex items-start gap-2 p-2 text-amber-100 bg-amber-600/15">
            <input type="checkbox" checked={ack} className="mt-1" onChange={e=>acknowledge(e.target.checked)}/>
            我已核對{!result.swept.length && '延伸帶未碰到掃掠、'}計算範圍與未納入的項目。</label>}
        </>}
        <p className="text-slate-300">一併扣除圖面中的自行車鋪面、行穿線、既有鋪面和島體，含隱藏圖層。人行道只保留貼接建築線的部分。請複核有效淨寬、無障礙銜接、出入口及權屬。變更軌跡後須重算。</p>
        <div className="flex gap-3 flex-wrap text-sky-300 underline">
          <a href="https://www.mlit.go.jp/road/road/bicycle/pdf/guideline.pdf" target="_blank" rel="noreferrer">日本自行車指引 II-50</a>
          <a href="https://www.mlit.go.jp/toshi/toshi_gairo_fr_000055.html" target="_blank" rel="noreferrer">日本街道設計</a>
          <a href="https://www.crow.nl/kennisproducten/handreiking-voorlopige-inrichtingskenmerken-gow30/" target="_blank" rel="noreferrer">荷蘭 CROW</a>
        </div>
      </section>
    </div>
    <footer className="flex flex-wrap gap-2 px-4 py-2 border-t border-white/10 justify-end">
      <button className={button+' mr-auto'} onClick={()=>onAction('refuge')}>另評估庇護島</button>
      <button className={button} onClick={onClose}>關閉</button>
      <button disabled={!result?.kept.length || !!result.error || (caution && !ack)} onClick={apply}
        className="px-3 py-2 rounded bg-teal-200 text-slate-950 font-bold disabled:opacity-35">{revise ? '更新人行道' : '建立人行道'}</button>
    </footer>
  </dialog>;
}
