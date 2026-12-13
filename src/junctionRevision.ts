import type {IslandElement,Point2D as Pt,RefugeDesign} from './types';
import {areaOf,boundaryError} from './refuge';
import {measureRoom} from './waiting';
import {replaceRefuge} from './refugeDesign';
import {asIsland,canPlace,overlapArea,treatments,type Decisions,type Lot,type SpaceInput,type SpaceResult} from './junctionSpace';
import {getElementPrimitives} from './markings';

export interface RevisionRow {
  original:IslandElement;
  no:number;
  before:Pt[];
  was:RefugeDesign;
  lot?:Lot;
  beforeArea:number;
  beforeDiameter?:number;
  overlap:number;
  reason?:string;
}
export interface Revision {
  history:boolean;
  rows:RevisionRow[];
  ready:boolean;
  lost:number;
  omitted:Decisions;
  choices:Decisions;
  before:number;
  after:number;
}

// 以實際占地配對。每座原島只接受一個分區，反向也必須唯一。分割、合併或位移太大時保留原物件。
export function revisionPreview(input:SpaceInput,result:SpaceResult,choices:Decisions,minimum?:number):Revision {
  const {settings,data}=input;
  const history=!result.stale.length;
  const old=data.elements.filter((e):e is IslandElement=>e.type==='island'&&!!e.refuge?.fromJunction&&settings.built.includes(e.id));
  const rows:RevisionRow[]=[];
  const epsilon=1e-6; // m²，忽略微米格網交點的捨入尾差
  const byLot=new Map<Lot,number>();
  for (const original of old) {
    const no=settings.built.indexOf(original.id)+1;
    if (history ? !original.previousRefuge?.refuge.fromJunction : !result.stale.includes(original.id)) continue;
    const last=history?original.previousRefuge!:undefined;
    const manual=!!(original.cpLeft||original.cpRight);
    const shape=manual?getElementPrimitives(original).find(p=>p.kind==='poly'):undefined;
    const before=last?.points??(shape?.kind==='poly'?shape.pts:original.points);
    const was=last?.refuge??original.refuge!;
    const row:RevisionRow={original,no,before,was,beforeArea:areaOf(before),overlap:0};
    rows.push(row);
    if(manual||boundaryError(before)){
      row.reason='原島含手調控制點或輪廓異常，請保留後另行檢查。';
      continue;
    }
    row.beforeDiameter=measureRoom(before).diameter;
    const regions=history?result.lots.filter(l=>l.placed===original.id):
      result.lots.filter(l=>overlapArea(before,l.region)>epsilon);
    for(const l of regions)byLot.set(l,(byLot.get(l)??0)+1);
    if (regions.length!==1) {
      row.reason=regions.length?'原島跨越多個新分區，請逐區重新判讀。':'原島已無對應餘地，請檢查新增車流及邊界。';
      continue;
    }
    const lot=row.lot=regions[0];
    if (!lot.outline||(!history&&!canPlace(lot))) {row.reason=lot.reason??'對應分區已被占用。';continue;}
    const shared=overlapArea(before,[lot.outline]);
    row.overlap=shared/(row.beforeArea+lot.usable-shared);
    if(history) continue;
    if(row.overlap<0.5)row.reason='新舊島體交集小於聯集一半，請核對位置。';
    else if(choices[lot.key])row.reason='該區另有已註記的用途。';
    else if(minimum && (!lot.room||lot.room.diameter<minimum))row.reason='未達專案要求的試放直徑 '+minimum.toFixed(3)+' m。';
  }
  for(const r of rows)if(!history&&r.lot&&(byLot.get(r.lot)??0)>1)r.reason='多座原島共用同一分區，請檢討合併情形。';
  rows.sort((a,b)=>a.no-b.no);
  const keep=Object.fromEntries(result.lots.filter(l=>!l.placed&&choices[l.key]).map(l=>[l.key,choices[l.key]]));
  const ready=!history&&rows.length>0&&rows.length===result.stale.length&&!data.unavailable.length&&data.paths.length>0&&
    rows.every(r=>!r.reason&&r.lot?.outline);
  const omitted=Object.fromEntries(Object.entries(choices).filter(([key])=>!Object.hasOwn(keep,key)));
  return {history,rows,ready,choices:keep,omitted,lost:Object.keys(choices).length-Object.keys(keep).length,
    before:rows.reduce((n,r)=>n+r.beforeArea,0),after:rows.reduce((n,r)=>n+(r.lot?.usable??0),0)};
}

export function revisionPatch(input:SpaceInput,revision:Revision) {
  if (!revision.ready||revision.history||input.data.unavailable.length||!input.data.paths.length) return [];
  return revision.rows.map(({original,lot})=>{
    const next=asIsland(lot!,input.data,input.settings,original.id);
    return replaceRefuge(original,{points:next.points,refuge:next.refuge!});
  });
}

export function revisionCsv(input:SpaceInput,revision:Revision) {
  const f=(n:number|undefined)=>n==null?'':n.toFixed(6);
  const rows:(string|number)[][]=[
    ['曲線島更新對照',revision.history?'各島保存的前版與現況':'依目前車流重算，未套用'],
    ['本次車流',input.data.paths.map(p=>p.name+' · '+p.vehicle).join('、')],
    ['未納入',input.data.unavailable.join('、')||'無'],
    ['本次淨距 m',input.settings.gap],['本次修圓上限 m',input.settings.radius],
    ['未沿用註記數',revision.lost],
    ['原島序號','物件識別碼','分區','原面積 m²','新面積 m²','增減 m²','交集／聯集','原試放直徑 m','新試放直徑 m','原淨距 m','原修圓上限 m','原車流','狀態'],
  ];
  for (const r of revision.rows) rows.push([r.no,r.original.id,r.lot?.index??'',f(r.beforeArea),
    f(r.lot?.outline?r.lot.usable:undefined),f(r.lot?.outline?r.lot.usable-r.beforeArea:undefined),
    f(r.overlap),f(r.beforeDiameter),f(r.lot?.room?.diameter),r.was.clearance,r.was.radius??'',r.was.sources.join('、'),
    r.reason??(revision.history?'已更新':revision.ready?'待確認':'整批暫停')]);
  rows.push(['原島序號','輪廓','點號','X (m)','Y (m)']);
  for (const r of revision.rows) for(const [label,ps] of [['原輪廓',r.before],['新輪廓',r.lot?.outline]] as const)
    ps?.forEach((p,i)=>rows.push([r.no,label,i+1,f(p.x),f(p.y)]));
  if(revision.lost) {
    rows.push(['未沿用註記','處理','環別','點號','原 X (m)','原 Y (m)']);
    Object.entries(revision.omitted).forEach(([key,choice],i)=>{
      try {
        const rings=JSON.parse(key) as number[][][];
        const coords=rings.flatMap((ps,j)=>ps.map(([x,y],k)=>[i+1,treatments[choice],j?'孔洞 '+j:'外環',k+1,f(x/1e6),f(y/1e6)]));
        rows.push(...coords);
      }catch {rows.push([i+1,treatments[choice],'原座標無法讀取']);}
    });
  }
  const quote=(v:string|number)=>typeof v==='number'||/^-?\d+\.\d{6}$/.test(v)?v:
    '"'+(/^\s*[=+@-]/.test(v)?"'":'')+v.replaceAll('"','""')+'"';
  return '\ufeff'+rows.map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n';
}
