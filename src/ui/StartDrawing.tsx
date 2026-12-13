import { ArrowRight, Bike, FilePlus2, FolderOpen, X } from 'lucide-react';
import { version } from '../../package.json';

function RoadSketch() {
  return <svg viewBox="0 0 168 160" aria-hidden="true" className="w-[168px] shrink-0">
    <defs><pattern id="zebra" x="0" y="0" width="7" height="10" patternUnits="userSpaceOnUse">
      <rect width="3" height="10" fill="#c2d3de"/>
    </pattern></defs>
    <g transform="translate(84 80) rotate(-25)" fill="none">
      {Array.from({ length:4 }, (_,i) => <g key={i} transform={`rotate(${i * 90})`}>
        <path d="M-25 -92 V-54 Q-25 -25 -54 -25 H-92" stroke="#648698" strokeWidth="1.4"/>
        <rect x="-24" y="-92" width="48" height="37" fill="#253642" />
        <path d="M-1 -90 V-54 M1 -90 V-54" stroke="#ffc763" strokeWidth="1.2"/>
        <path d="M-12 -90 V-54 M12 -90 V-54" stroke="#9aafbd" strokeDasharray="5 4" />
        <rect fill="url(#zebra)" x="-22" y="-51" width="44" height="9"/>
        <path d="M-23 -54 H-2" stroke="#d2dae0" strokeWidth="2"/>
      </g>)}
      <path d="M-92 18 H-60 Q-18 18 -18 60 V92" stroke="#3cd6c4" opacity=".26" strokeWidth="12"/>
      <path d="M-92 18 H-60 Q-18 18 -18 60 V92" stroke="#5eead4" strokeWidth="1.8" strokeDasharray="4 3"/>
      <path d="M-45 9 H-10 V44 Q-12 13 -45 9" stroke="#77f6e8" fill="#127872"/>
    </g>
  </svg>;
}

export function StartDrawing({ create, open, dismiss, sample, dutch, street, audit, curve, whole }: {
  whole?:()=>void; curve?:()=>void; audit?: () => void; create: () => void; open: () => void; dismiss: () => void; sample: () => void; dutch: () => void; street: () => void;
}) {
  return <section id="start-drawing" aria-label="開始繪圖" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(530px,calc(100%-32px))] bg-[#20262e]/98 border border-[#435160] shadow-2xl rounded-xl max-h-[calc(100%-12px)] overflow-auto">
    <button onClick={dismiss} aria-label="關閉開始繪圖" className="absolute right-1 top-1 p-2 hover:text-white text-slate-400"><X size={17}/></button>
    <div className="flex items-center justify-between gap-4 pl-6 py-5">
      <div className="pr-4 sm:pr-0 flex-1">
        <div className="text-teal-300 tracking-wide font-semibold mb-1">WebTrafficCAD <span className="ml-1 text-slate-400 font-normal">{version}</span></div>
        <h1 className="text-[21px] font-semibold text-slate-50 mb-4">開始設計路口</h1>
        <button onClick={create} className="w-full flex items-center justify-between font-semibold bg-teal-200 text-slate-950 px-3 py-3 rounded-md hover:bg-teal-100">
          ＋ 設計十字路口 <ArrowRight size={16}/>
        </button>
        <button onClick={dutch} className="mt-2 w-full flex gap-2 items-center font-semibold text-teal-200 border border-teal-200/40 px-3 py-2.5 rounded-md hover:bg-teal-300/10">
          <Bike size={17}/>荷式保護路口<ArrowRight className="ml-auto" size={16}/>
        </button>
        <div className="flex gap-4 mt-3 text-slate-200">
          <button onClick={open} className="flex items-center gap-1.5 hover:text-teal-200 py-1"><FolderOpen size={16}/>開啟專案</button>
          <button onClick={dismiss} className="flex items-center gap-1.5 hover:text-teal-200 py-1"><FilePlus2 size={15}/>空白繪圖</button>
        </div>
      </div>
      <div className="hidden sm:block mr-6"><RoadSketch/></div>
    </div>
    <button onClick={street} className="w-full px-6 py-2.5 flex gap-2 items-center border-t border-white/10 hover:bg-white/5 text-left">
      <span className="rounded text-teal-200 bg-teal-300/10 px-2 py-1">街道規劃</span>
      <span className="flex-1">從建築線與車流推算人行道</span><ArrowRight size={16}/>
    </button>
    {whole && <button id="space-sample" onClick={whole} className="w-full px-6 py-2.5 flex gap-2 items-center border-t border-white/10 hover:bg-white/5 text-left">
      <span className="rounded text-teal-200 bg-teal-300/10 px-2 py-1">全路口差集</span>
      <span className="flex-1">從零座島、12 條車流開始</span><ArrowRight size={16}/>
    </button>}
    {curve && <button id="curve-sample" onClick={curve} className="w-full px-6 py-2.5 flex gap-2 items-center border-t border-white/10 hover:bg-white/5 text-left">
      <span className="rounded text-teal-200 bg-teal-300/10 px-2 py-1">曲線庇護島</span>
      <span className="flex-1">依車輛軌跡修圓與重算</span><ArrowRight size={16}/>
    </button>}
    {audit && <button id="audit-sample" onClick={audit} className="w-full px-6 py-2.5 flex gap-2 items-center border-t border-white/10 hover:bg-white/5 text-left">
      <span className="rounded text-teal-200 bg-teal-300/10 px-2 py-1">全圖淨距</span>
      <span className="flex-1">用八條軌跡檢查荷式路口</span><ArrowRight size={16}/>
    </button>}
    <button onClick={sample} className="w-full px-6 py-3 flex gap-2 items-center border-t border-white/10 bg-black/10 hover:bg-white/5 text-left">
      <span className="rounded text-teal-200 bg-teal-300/10 px-2 py-1">範例</span>
      <span className="flex-1">用車輛軌跡找出庇護島</span><ArrowRight size={16}/>
    </button>
  </section>;
}
