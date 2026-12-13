import { areaOf } from './refuge';
import type { RefugeReview } from './refugeReview';
import { dist } from './simulation/geom';
import type { ResultEntry } from './simulation/store';
import type { IslandElement, Point2D, RefugeDesign, RefugeSnapshot } from './types';

export function selectedSources(design: RefugeDesign | undefined, entries: ResultEntry[]) {
  // 新加入的車種預設列入。保留使用者先前明確排除的組合。
  const excluded = new Set(design?.excludedKeys);
  return entries.filter(e => !excluded.has(e.key)).map(e => e.key);
}

export function omittedSources(design: RefugeDesign, active: ResultEntry[]) {
  const keys = new Set(active.map(e => e.key));
  return design.sources.filter((_,i) => !design.sourceKeys || !keys.has(design.sourceKeys[i]));
}

type SourceInfo = { key:string; path:{name:string}; result:{vehicle:{name:string}} };
export function refugeDesign(boundary: Point2D[], clearance: number, radius: number,
    entries: SourceInfo[], active: SourceInfo[], original?: RefugeDesign): RefugeDesign {
  const excluded = new Set(original?.excludedKeys);
  for (const e of entries) excluded.add(e.key);
  for (const e of active) excluded.delete(e.key);
  return {
    ...(original?.templateRole ? { templateRole:original.templateRole } : {}),
    boundary, clearance, radius, sourceKeys: active.map(e => e.key), excludedKeys: [...excluded].sort(),
    sources: active.map(e => e.path.name + ' · ' + e.result.vehicle.name),
  };
}

// 以目前島體（含手調控制點）作為前版，交換後仍可再切回。候選區不得沿用舊的曲線控制點。
export function replaceRefuge(original: IslandElement, next: RefugeSnapshot): IslandElement {
  const { points, cpLeft, cpRight, refuge } = original;
  if (!refuge) throw new Error('僅能更新庇護島');
  return {
    ...original, points:next.points, cpLeft:next.cpLeft, cpRight:next.cpRight, refuge:next.refuge,
    previousRefuge: { points, cpLeft, cpRight, refuge },
  };
}

export function sameDesign(current: IslandElement, next: IslandElement) {
  const compare = ({ points, cpLeft, cpRight, refuge }: IslandElement) => JSON.stringify({
    points, cpLeft, cpRight, curve:refuge?.curve, rollingRadius:refuge?.rollingRadius, boundary:refuge?.boundary, clearance:refuge?.clearance, radius:refuge?.radius ?? 0,
    sourceKeys:refuge?.sourceKeys, sources:refuge?.sources, excludedKeys:refuge?.excludedKeys ?? [],
  });
  return compare(current) === compare(next);
}

function metrics(r: RefugeReview) {
  const shape = r.polygon;
  return [
    r.invalid ? null : areaOf(shape),
    r.invalid ? null : shape.reduce((s,p,i) => s + dist(p, shape[(i+1)%shape.length]),0),
    r.island.refuge!.clearance, r.island.refuge!.radius ?? 0, r.required,
    r.rows.filter(row => row.warning).length,
  ];
}

export function compareRefuges(current: RefugeReview, proposed: RefugeReview) {
  const a = metrics(current), b = metrics(proposed);
  const changes = ['面積 (m²)','周長 (m)','建島淨距 (m)','圓角上限 (m)','檢核要求 (m)','異常組數'].map((name,i) => ({
    name, from:a[i], to:b[i], change:a[i] == null || b[i] == null ? null : b[i]! - a[i]!,
  }));
  // 警示排序會因島形而不同，須以路徑和車種對應，不可依列號比對。
  const before = new Map(current.rows.map(r => [r.entry.key, r]));
  const rows = proposed.rows.map(r => ({ from:before.get(r.entry.key)!, to:r }));
  return { changes, rows, current, proposed };
}

export type RefugeComparison = ReturnType<typeof compareRefuges>;
export const metricText = (v: number | null) => v == null ? '無效' : String(+v.toFixed(3));

export function refugeComparisonCsv(comparison: RefugeComparison, name: string) {
  const { changes, rows, current, proposed } = comparison;
  const textCell = (s: string) => {
    const safe = /^[\s]*[=+@-]/.test(s) ? "'" + s : s;
    return '"' + safe.replaceAll('"','""') + '"';
  };
  const lines = [
    ['項目','現況',name,'差額'],
    ...changes.map(m => [m.name, ...[m.from,m.to,m.change].map(metricText)]),
    ['建島軌跡',textCell(current.island.refuge!.sources.join('、')),textCell(proposed.island.refuge!.sources.join('、'))],
    ['未能核對的原始組合',textCell(current.unverified.join('、')),textCell(proposed.unverified.join('、'))],
    ['隱藏或無結果的路徑',textCell(current.missing.join('、'))],
    ['路徑與車種','現況淨距',name+'淨距','路徑識別碼','車種識別碼'],
    ...rows.map(({from,to}) => [textCell(to.name),from.label,to.label,textCell(to.entry.pathId),textCell(to.entry.vehicleId)]),
    ['兩案均依目前可見且完成的軌跡檢核。未掃掠空間仍須檢查行人動線與適用規範。'],
  ];
  return '\ufeff' + lines.map(r => r.join(',')).join('\r\n');
}

/** 供圖面放樣比對。完整軌跡與車種仍以同版專案 JSON 為準。 */
export function outlineCsv(item:IslandElement) {
  const design=item.refuge!;
  const quote=(s:string)=>'"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
  const rows:(string|number)[][]=[
    ['庇護島輪廓','公尺，圖面座標，末點連回首點。請保留同版專案 JSON 供重算。'],
    ['圖元識別碼',quote(item.id||'未套用候選')],
    ['演算法',design.curve??'傳統圓角'],['掃掠外加淨距 (m)',design.clearance],
    ['島頭圓角上限 (m)',design.radius??0],['實際滾圓半徑 (m)',design.rollingRadius??''],
    ['輪廓面積 (m²)',areaOf(item.points).toFixed(6)],
    ['來源順序','路徑與車種','組合識別碼'],
    ...design.sources.map((s,i)=>[i+1,quote(s),quote(design.sourceKeys?.[i]??'')]),
    ['輪廓','點號','X (m)','Y (m)','沿邊累距 (m)'],
  ];
  const trace=(label:string,points:Point2D[])=>{
    let station=0;
    points.forEach((p,i)=>{
      if (i) station+=dist(points[i-1],p);
      rows.push([label,i+1,p.x.toFixed(9),p.y.toFixed(9),station.toFixed(6)]);
    });
  };
  trace('原始邊界',design.boundary??[]);
  trace('重算輪廓',item.points);
  return '\ufeff'+rows.map(row=>row.join(',')).join('\r\n')+'\r\n';
}
