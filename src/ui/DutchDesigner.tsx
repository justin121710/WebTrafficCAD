import { useEffect, useMemo, useRef, useState } from 'react';
import {buildStudy,aerialOptions,studyPlan,studyVehicles,type StudyResult} from '../fieldStudy';
import { Bike, X } from 'lucide-react';
import { cycleGeometry,blockFrame,blockGaps,type BlockFrame,approaches, dutchCases, dutchError, dutchFields, dutchMetrics, dutchPlan, type DutchOptions } from '../dutch';
import { besideDrawing, drawingShapes, placeDrawing } from '../placement';
import { primitivesBounds } from '../markings';
import { renderPrimitives } from '../renderPrimitives';
import type { CadElement } from '../types';

const n = (v:number) => String(+v.toFixed(2));
const button = 'rounded border border-white/15 px-3 py-2 hover:bg-white/5 aria-pressed:text-teal-100 aria-pressed:border-teal-300/60 aria-pressed:bg-teal-500/10';

function StreetPlan({ plan, detail, stage }: { plan: CadElement[]; detail:boolean; stage:number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    const shapes = drawingShapes(plan);
    const box = primitivesBounds(shapes);
    const range = Math.max(box.maxX-box.minX,box.maxY-box.minY);
    const center = primitivesBounds(drawingShapes(plan.filter(el=>el.type==='stop_line')));
    const zoom = 940 / (detail ? Math.max(center.maxX-center.minX,center.maxY-center.minY)+21 : range);
    ctx.fillStyle = '#121820';
    ctx.fillRect(0,0,1000,1000);
    const layers=stage===1?plan.filter(e=>e.type==='BuildingLine'):stage===2?
      plan.filter(e=>e.type!=='bicycle_lane'&&e.type!=='crossing_dashed'&&e.type!=='Sidewalk'):plan;
    renderPrimitives(ctx,drawingShapes(layers),{ zoom,w2s:(x,y) => ({x:500+x*zoom,y:500-y*zoom}) });
    // Preview the actual cubic centre lines separately from the shared red pavement.
    ctx.save();
    ctx.translate(500,500);
    ctx.scale(zoom,-zoom);
    ctx.strokeStyle='#ffeed1';
    ctx.setLineDash([0.65,0.42]);
    ctx.lineWidth=0.115;
    for(const el of layers) if(el.type==='bicycle_lane'&&!el.junction){
      ctx.beginPath();
      ctx.moveTo(el.points[0].x,el.points[0].y);
      for(let i=1;i<el.points.length;i++){
        const p=el.points[i],c=el.cpRight[i-1],d=el.cpLeft[i];
        ctx.bezierCurveTo(c.x,c.y,d.x,d.y,p.x,p.y);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#121820';
    ctx.fillRect(12,920,200,80);
    ctx.fillStyle = '#dde8ee';
    ctx.font = '24px sans-serif';
    ctx.fillText('5 m',28,960);
    ctx.fillRect(28,976,5*zoom,4);
  }, [plan,detail,stage]);
  return <canvas width={1000} height={1000} ref={ref} className="w-full rounded max-h-[55dvh] object-contain bg-[#121820]" aria-label="荷式保護路口平面圖"/>;
}

export function DutchDesigner({ elements, onApply, onClose, onStudy }: {
  elements:CadElement[]; onApply:(items:CadElement[])=>void; onClose:()=>void; onStudy?:(study:StudyResult,o:DutchOptions)=>void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [o,change] = useState<DutchOptions>(dutchCases[0].options);
  const [frame,fixFrame]=useState<BlockFrame>();
  const [stage,step]=useState(0);
  const [vehicleIds,vehicles]=useState(studyVehicles);
  const [busy,working]=useState(false);
  const [failure,fail]=useState('');
  const worker=useRef<Worker|null>(null);
  const fallback=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  useEffect(()=>()=>{worker.current?.terminate();clearTimeout(fallback.current);},[]);
  const [detail,setDetail] = useState(true);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  },[]);
  const error = dutchError(o,frame) || (stage&&!frame&&o.frontage===0?'空照推演需要建築線，請輸入外距。':'');
  const curve=cycleGeometry(o);
  const gaps=frame && blockGaps(o,frame);
  const plan = useMemo(() => error ? [] : stage ? studyPlan(o,frame).items : dutchPlan(o,frame),[o,error,frame,stage]);
  const metrics = error ? null : dutchMetrics(o);
  const existing = useMemo(() => drawingShapes(elements),[elements]);
  function apply() {
    if (error) return;
    if(stage&&onStudy){
      if(stage<3){step(stage+1);return;}
      if (!vehicleIds.length||busy) return;
      fail('');working(true);
      const request={o,frame,vehicleIds};
      const retry=()=>{
        worker.current?.terminate();
        fallback.current=setTimeout(()=>{
          try {onStudy(buildStudy(request),o);}
          catch(err) {fail(err instanceof Error?err.message:'請檢查路口尺寸。');}
          finally {working(false);}
        },80);
      };
      try {
        const w=new Worker(new URL('../fieldStudy.worker.ts',import.meta.url),{type:'module'});
        worker.current=w;
        w.onmessage=({data})=>{
          w.terminate();working(false);
          if(data.error) fail(data.error);
          else onStudy(data,o);
        };
        w.onerror=e=>{e.preventDefault();retry();};
        w.postMessage(request);
      } catch {retry();}
      return;
    }
    onApply(existing.length ? placeDrawing(plan,besideDrawing(existing,plan),0) : plan);
  }
  return <dialog ref={ref} aria-labelledby="dutch-heading" onCancel={onClose} onKeyDown={e=>e.stopPropagation()}
    className="m-auto max-h-[95dvh] w-[990px] max-w-[96vw] open:flex flex-col rounded-xl border border-white/15 bg-[#20262e] text-slate-100 shadow-xl backdrop:bg-black/60">
    <header className="shrink-0 flex items-center gap-3 px-4 py-3 border-b border-white/10">
      <Bike size={23} className="text-teal-200"/>
      <h2 id="dutch-heading" className="font-semibold text-base">荷式保護路口</h2>
      <span className="hidden sm:block text-slate-400">右側通行　／　四岔正交　／　單向自行車道</span>
      <button onClick={onClose} className="ml-auto p-1" aria-label="關閉荷式路口"><X size={18}/></button>
    </header>
    <div className="grid md:grid-cols-[1fr_1.15fr] gap-5 p-4 min-h-0 overflow-auto">
      <fieldset disabled={busy} className="space-y-3 min-w-0">
        {onStudy&&<div className="bg-teal-950/50 border border-teal-300/30 rounded-lg p-3 space-y-2">
          <button id="aerial-start" className={button+' w-full text-left'} aria-pressed={!!stage} onClick={()=>{
            change(aerialOptions);fixFrame(blockFrame(aerialOptions));step(1);setDetail(false);fail('');vehicles(studyVehicles);
          }}>空照推演　／　建築線 → 車道 → 三車種掃掠</button>
          {stage>0&&<>
            <div className="flex flex-wrap gap-1">{['街廓','左轉車道','自行車與車流'].map((t,i)=>
              <button key={t} className={button} aria-pressed={stage===i+1} onClick={()=>step(i+1)}>{i+1}　{t}</button>)}</div>
            <p className="text-slate-300">{stage===1?'以四個切角街廓開始。外距可解除固定後調整。':stage===2?'調整各進口、儲車長與漸變段，保留已固定的街廓。':'每個進口計入各車道直行、內側左轉、外側右轉。彎道前軸半徑左 12.2 m、右 12.8 m。'}</p>
            {stage===3&&<div className="flex flex-wrap gap-3">{studyVehicles.map((id,i)=>
              <label key={id}><input type="checkbox" checked={vehicleIds.includes(id)} className="accent-teal-300 mr-1" onChange={()=>
                vehicles(studyVehicles.filter(v=>v===id?!vehicleIds.includes(v):vehicleIds.includes(v)))}/>{['小客車','公車','大貨車 SU-9'][i]}</label>)}</div>}
          </>}
        </div>}

        <div className="grid grid-cols-2 gap-2">
          {dutchCases.map(c=><button key={c.name} className={button+' text-left'} aria-label={c.name}
            aria-pressed={dutchFields.every(([key])=>c.options[key]===o[key]) && c.options.left.every((v,i)=>v===o.left[i])} onClick={()=>{if(stage) fixFrame(undefined);step(0);fail('');change(c.options);}}>
            <strong className="block text-[14px] mb-1">{c.name}</strong>
            <span className="leading-relaxed text-slate-300">{c.description}</span>
          </button>)}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-2 gap-y-2">
          {dutchFields.slice(0,9).map(([key,label,min,max])=><label key={key} className="block min-w-0">{label}
            <input type="number" min={min} max={max} required step={['east','north'].includes(key) ? 1 : 'any'}
              value={Number.isFinite(o[key]) ? o[key] : ''} onChange={e=>change({...o,[key]:e.target.valueAsNumber})}
              className="mt-1 w-full rounded border border-white/15 bg-black/25 px-2 py-1 text-sm font-mono invalid:border-red-400"/>
          </label>)}
        </div>
        {!error&&<div className="bg-black/20 p-2 rounded space-y-2">
          <div className="flex gap-2 items-center flex-wrap"><b>自行車設計速率</b>
            {[6.1,12.2].map((r,i)=><button key={r} className={button} aria-pressed={o.bikeRadius===r} onClick={()=>change({...o,bikeRadius:r})}>{i?20:12} km/h</button>)}</div>
          <p id="cycle-check" className={curve.minimum<6?'text-amber-200':'text-teal-200'}>中心線最小 R 約 {n(curve.minimum)} m　內緣約 {n(curve.inside)} m　外緣約 {n(curve.outside)} m</p>
          <p>漸移段長 {n(curve.length)} m，最小 R 約 {n(curve.shiftRadius)} m。<a className="underline text-sky-200" href="https://www.crow.nl/actueel/fietsberaadnotitie-vernieuwde-inzichten-in-boogstralen-en-remafstanden/" target="_blank" rel="noreferrer">CROW 2025 研究建議</a> 12／20 km/h 分別採 6／12 m。{curve.minimum<6?'目前低於低速建議，請加大半徑。':'已預留貝茲曲率差。'}</p>
        </div>}
        <div className="rounded-md border border-white/15 p-3 space-y-2">
          <label className="flex gap-2 items-center text-teal-200">
            <input type="checkbox" className="accent-teal-300" checked={!!frame} disabled={!frame && (o.frontage===0 || !!error)}
              onChange={e=>fixFrame(e.target.checked?blockFrame(o):undefined)}/>固定示意建築線
          </label>
          {gaps ? <>
            <p id="block-gaps">自行車道外距　東西向 {Number.isFinite(gaps.ew)?n(gaps.ew):'—'} m　南北向 {Number.isFinite(gaps.ns)?n(gaps.ns):'—'} m</p>
            <p className="text-slate-400">調整路幅與穿越退縮時維持四面示意街廓。解除後恢復共用外距。僅限本次範本。</p>
          </> : <div className="grid grid-cols-2 gap-2 items-end">
          <label>{dutchFields[9][1]}
            <input type="number" min={0} max={15} step="any" required value={Number.isFinite(o.frontage) ? o.frontage : ''}
              onChange={e=>change({...o,frontage:e.target.valueAsNumber})}
              className="mt-1 w-full rounded border border-white/15 bg-black/25 px-2 py-1 text-sm font-mono invalid:border-red-400"/>
          </label>
          <p className="text-slate-300">由自行車道外緣量至示意街廓。設 0 可自行繪製。</p>
          </div>}
        </div>
        <fieldset className="rounded-md border border-white/15 px-3 pb-3">
          <legend className="px-1 text-teal-200">左轉附加車道</legend>
          <div className="flex justify-between flex-wrap py-2 gap-2">{approaches.map((dir,i)=>
            <label key={i} className="flex gap-1 items-center"><input type="checkbox" className="accent-teal-300"
              checked={o.left[i]} onChange={()=>change({...o,left:o.left.map((x,j)=>i===j ? !x : x)})}/>{dir}側進口</label>)}</div>
          {o.left.some(Boolean) && <div className="grid grid-cols-3 gap-2">
            {dutchFields.slice(10).map(([key,label,min,max])=><label key={key} className="min-w-0">{label}
              <input type="number" min={min} max={max} step="any" required value={Number.isFinite(o[key]) ? o[key] : ''}
                onChange={e=>change({...o,[key]:e.target.valueAsNumber})}
                className="mt-1 w-full rounded border border-white/15 bg-black/25 px-2 py-1 text-sm font-mono invalid:border-red-400"/>
            </label>)}
          </div>}
          <p className="mt-2 text-slate-300">由中央分隔帶展開，維持直行車道對正。儲車長度從停止線起算，另加漸變段。切換「完整路段」看全長。</p>
        </fieldset>
        {error ? <p className="text-red-200 py-2" role="alert">{error}</p> : metrics && <div className="bg-black/20 border border-white/10 rounded-md p-3 space-y-2">
          <table className="w-full tabular-nums text-right" id="dutch-metrics">
            <thead className="text-slate-400"><tr><th className="text-left">路臂</th><th>車行路幅</th><th>中央島寬</th><th>最長單段</th><th>含自行車道</th></tr></thead>
            <tbody>{metrics.rows.map((row,i)=><tr key={i} className="border-b border-white/10">
              <td className="text-left py-1">{approaches[i]}側</td>
              <td>{n(row.carriageway)} m</td><td>{n(row.island)} m</td><td className="text-teal-200">{n(row.singleStage)} m</td><td>{n(row.corridor)} m</td>
            </tr>)}</tbody>
          </table>
          {!stage?<p>每座轉角島約 <b className="text-teal-200">{n(metrics.cornerArea)} m²</b>　中央庇護島 {metrics.medians} 座</p>:<p>先留空所有島頭，完成掃掠後再選擇島形。</p>}
          <p className="text-slate-400">中央等候區在兩段行穿線之間，與自行車穿越帶另一側的島頭分開量測。單段只計機動車道。退縮由相交車道邊線量至自行車穿越帶近緣。</p>
        </div>}
        <details className="text-slate-300 leading-relaxed">
          <summary className="cursor-pointer text-teal-200 py-1">荷蘭案例與適用限制</summary>
          <p>荷蘭的住宅街道與區域聯絡道路承擔不同功能。本工具示範後者的分隔配置。先確認網路連續性、轉彎視距和交織，再調整島形。</p>
          <p>荷蘭 540 處市區無號誌優先路口研究發現，自行車道外偏 2 至 5 m 與較低事故機率相關。不可直接推定本圖的號誌配置、優先順序或合格尺寸。</p>
          <div className="flex flex-wrap gap-x-4 text-sky-300 underline">
            <a href="https://zoek.officielebekendmakingen.nl/stcrt-2023-17618.html" target="_blank" rel="noreferrer">荷蘭政府道路分類</a>
            <a href="https://www.crow.nl/kennisproducten/toolbox-fietsvriendelijke-kruispunten-in-amsterdam/" target="_blank" rel="noreferrer">阿姆斯特丹案例</a>
            <a href="https://doi.org/10.1016/j.aap.2010.11.005" target="_blank" rel="noreferrer">Schepers 等，2011</a>
          </div>
        </details>
      </fieldset>
      <section className="space-y-2 min-w-0 md:sticky md:top-0 md:self-start">
        <div className="flex gap-2 items-center">
          <b className="mr-auto">平面預覽</b>
          <button className={button} aria-pressed={detail} onClick={()=>setDetail(true)}>路口細部</button>
          <button className={button} aria-pressed={!detail} onClick={()=>setDetail(false)}>完整路段</button>
        </div>
        {plan.length>0 ? <StreetPlan plan={plan} detail={detail} stage={stage}/> : <p className="grid min-h-32 place-items-center bg-black/20">請先調整左側尺寸。</p>}
        <div className="flex gap-x-3 gap-y-1 flex-wrap">
          <span className="text-[#ff988b]">■ 自行車動線</span><span className="text-cyan-200">□ 島體與建築線</span>
          <span className="text-[#abc9b6]">■ 分隔帶</span><span>▥ 行穿線與等候區</span>
        </div>
        <p className="rounded bg-amber-900/20 text-amber-100 p-2.5 leading-relaxed">白色虛線為騎乘線預覽。範本採示例尺寸及本工具標線。尚未套用車輛掃掠。請另核對車種、號誌、優先路權、視距及無障礙等候空間。紅色只表示自行車動線。</p>
      </section>
    </div>
    <footer className="flex flex-wrap gap-2 items-center justify-end px-4 py-2 border-t border-white/10">
      <span className="mr-auto text-slate-300">{failure?<b role="alert" className="text-amber-200">{failure}</b>:stage?'空照量讀示例。計算會依 0.30 m 淨距修整新等候區與分隔帶。':elements.length ? '保留原圖，於右側新增一組。' : '建築線為示意，請依實測修正後推算人行道。'}</span>
      <button className={button} onClick={onClose}>取消</button>
      <button className="rounded px-4 py-2 font-bold bg-teal-200 text-slate-950 hover:bg-teal-100 disabled:opacity-35" disabled={!!error||busy||(stage===3&&!vehicleIds.length)} onClick={apply}>{busy?'檢查車流與鋪面…':stage===3?'推算全路口差集':stage===2?'配置自行車道':stage===1?'配置左轉車道':'建立荷式路口'}</button>
    </footer>
  </dialog>;
}
