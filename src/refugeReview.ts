import { refugeLabel } from './markings';
import { areaOf } from './refuge';
import { checkClearance, clearanceViolation, CLEARANCE_RANGE } from './simulation/analysis';
import { bboxOf, bboxOverlap, dist, segmentsIntersect } from './simulation/geom';
import { buildObstacles } from './simulation/obstacles';
import type { SimDoc, Pt } from './simulation/model';
import type { ResultEntry } from './simulation/store';
import type { IslandElement } from './types';

function invalidOutline(pts: Pt[]) {
  if (pts.length < 3 || areaOf(pts) < 1e-8) return true;
  for (let i = 0; i < pts.length; i++) {
    const b = pts[(i+1) % pts.length];
    if (dist(pts[i], b) < 1e-9) return true;
    for (let j = i + 2; j < pts.length; j++) {
      if (i === 0 && j === pts.length-1) continue;
      if (segmentsIntersect(pts[i], b, pts[j], pts[(j+1) % pts.length])) return true;
    }
  }
  return false;
}

// 畫面與報表共用一次檢核。依建島時的路徑與車種識別碼追蹤漏檢，避免改名或同名造成誤判。
export function reviewRefuge(island: IslandElement, doc: SimDoc, entries: ResultEntry[]) {
  const original = island.refuge!;
  const required = Math.max(doc.settings.bufferM, original.clearance);
  const obstacles = buildObstacles([island], { islandIsHard: true });
  const polygon = obstacles[0]?.polygon ?? [];
  const invalid = invalidOutline(polygon);
  const paths = new Set(doc.paths.map(p => p.id));
  const rows = entries.filter(e => !e.partial && paths.has(e.pathId)).map(entry => {
    const r = entry.result;
    const name = entry.path.name + ' · ' + r.vehicle.name;
    if (invalid || !r.hulls.length || r.status !== 'ok' || r.metrics.jackknife)
      return { entry, name, label:'無法檢核', warning:true, usable:false };
    const { minClearance: d } = checkClearance(r.hulls, obstacles, required);
    const warning = d !== null && clearanceViolation(d, required);
    const label = d === null ? '超過 ' + Math.max(CLEARANCE_RANGE, required) + ' m' : d <= 0 ?
      '侵入或接觸' : (warning ? '不足 ' : '') + d.toFixed(3) + ' m';
    return { entry, name, label, warning, usable:true };
  }).sort((a,b) => Number(b.warning) - Number(a.warning));
  const seen = new Set(rows.map(r => r.entry.pathId));
  const missing = doc.paths.filter(p => !seen.has(p.id)).map(p => p.name);
  const checked = new Set(rows.filter(r => r.usable).map(r => r.entry.key));
  const unverified = original.sources.filter((_, i) => !original.sourceKeys || !checked.has(original.sourceKeys[i]));
  return { island, polygon, invalid, required, rows, missing, unverified, buffer:doc.settings.bufferM };
}

export type RefugeReview = ReturnType<typeof reviewRefuge>;
const esc = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

function plan({ rows, polygon, required }: RefugeReview) {
  const b = bboxOf(polygon);
  const x = (b.minX+b.maxX)/2, y = (b.minY+b.maxY)/2;
  const padding = Math.max(3, required+1);
  const zoom = Math.min(700/(b.maxX-b.minX+2*padding), 308/(b.maxY-b.minY+2*padding));
  const frame = { minX:x-350/zoom, maxX:x+350/zoom, minY:y-154/zoom, maxY:y+154/zoom };
  const path = (pts: Pt[]) => 'M' + pts.map(p => (350+(p.x-x)*zoom).toFixed(2) + ',' +
    (154-(p.y-y)*zoom).toFixed(2)).join('L') + 'Z';
  const envelopes = rows.filter(r => r.usable).map(({entry,warning}) => {
    const hulls = entry.result.hulls.filter(h => bboxOverlap(h.bbox, frame));
    return '<g opacity=".65" fill="' + (warning ? '#cf5838' : '#88a8bf') + '">' +
      hulls.map(h => '<path d="'+path(h.pts)+'"/>').join('') + '</g>';
  }).reverse().join('');
  const step = 10 ** Math.floor(Math.log10(100 / zoom));
  const meters = [5,2,1].find(k => k * step * zoom <= 100)! * step;
  return `<svg viewBox="0 0 700 308" role="img" aria-label="島體及車輛掃掠範圍">
    <rect width="700" height="308" fill="#f2f6f8"/><path fill="#77d6ba" stroke="#00665d" stroke-width="2" d="${path(polygon)}"/>
    ${envelopes}<path fill="none" stroke="#005d53" stroke-width="1.5" d="${path(polygon)}"/>
    <g transform="translate(15 284)"><rect x="-5" y="-12" width="166" height="28" fill="white" opacity=".95"/>
    <path stroke="#1e3546" stroke-width="2" fill="none" d="M0 -5V3H${meters*zoom}V-5"/>
    <text x="${meters*zoom+8}" y="6" font-size="13">${+meters.toPrecision(3)} m</text></g></svg>`;
}

// 純文字與向量圖，開啟與列印不需要指令碼、外部字型或網路。
export function refugeReportHtml(review: RefugeReview, title: string, date = new Date()) {
  const { island, polygon, required, buffer, rows, unverified, missing, invalid } = review;
  const perimeter = polygon.reduce((total,p,i) => total + dist(p, polygon[(i+1)%polygon.length]), 0);
  const warn = rows.filter(r => r.warning).length;
  const cells = rows.map(({ entry, label, warning }) => {
    const v = entry.result.vehicle;
    const widths = [v.W,v.trailer?.W,v.trailer2?.W].filter(w => w != null).map(w => w!.toFixed(2));
    return `<tr><td>${esc(entry.path.name)}</td><td>${esc(v.name)}</td><td>${widths.join(' / ')}</td>
      <td>${v.mirror.toFixed(2)}</td><td class="${warning ? 'warn' : ''}">${esc(label)}</td></tr>`;
  }).join('');
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}｜庇護島淨距檢核</title>
  <style>
    @page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:24px auto;max-width:700px;color:#193547;
    font:14px/1.55 system-ui,sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
    header,footer{display:flex;justify-content:space-between;gap:14px;color:#396275}
    header{border-bottom:3px solid #007163;padding-bottom:9px}h1{font-size:24px;margin:14px 0 0}
    h2{font-size:16px;margin:14px 0 5px}p{margin:5px 0}section{display:flex;flex-wrap:wrap;gap:12px 30px;margin:14px 0}
    strong{display:block;font-size:18px;color:#00685a}svg{display:block;width:100%}
    figure{margin:0;break-inside:avoid}table{border-collapse:collapse;width:100%}
    th,td{padding:6px 9px;text-align:left;border-bottom:1px solid #cbd6dc}tr{break-inside:avoid}th{background:#edf3f6}
    .warn{font-weight:bold;color:#a4371b}small,footer,figcaption{font-size:12px;color:#425e70}
    footer{border-top:1px solid #9fb5c1;padding-top:10px;margin-top:15px}
    @media print{body{margin:0;max-width:none;font-size:12px}h2{break-after:avoid}}
    @media screen and (max-width:740px){body{margin:12px}th,td{padding:4px;font-size:12px}}
  </style></head><body>
  <header><b>WebTrafficCAD　／　道路設計</b><span>${date.toISOString().slice(0,16).replace('T',' ')} UTC</span></header>
  <h1>${refugeLabel(island.refuge)}淨距檢核</h1><p>${esc(title)}　·　${esc(island.id)}</p>
  <section><div>島體面積<strong>${invalid ? '無效' : areaOf(polygon).toFixed(3)+' m²'}</strong></div>
  <div>周長<strong>${invalid ? '無效' : perimeter.toFixed(3)+' m'}</strong></div><div>要求淨距<strong>${required.toFixed(3)} m</strong></div>
  <div>可量測組數<strong>${rows.filter(r=>r.usable).length} 組</strong></div>
  <div>現況異常<strong class="${warn ? 'warn' : ''}">${warn} 組</strong></div>
  <div>原始組合未核對<strong class="${unverified.length ? 'warn' : ''}">${unverified.length} 組</strong></div></section>
  ${invalid ? '<p class="warn">島體輪廓無效，請檢查重複節點或自交。</p>' :
    '<figure>'+plan(review)+'<figcaption>綠色為島體，藍灰色為車輛掃掠，紅色為侵入或淨距不足的車輛掃掠。局部平面圖未加畫淨距帶，圖面上方為 +Y。</figcaption></figure>'}
  <h2>現況檢核</h2><p>建島淨距 ${island.refuge!.clearance.toFixed(3)} m，模擬淨距 ${buffer.toFixed(3)} m，取兩者較大值。</p>
  ${rows.length ? '<table><thead><tr><th>路徑</th><th>車種</th><th>車身／拖車寬 m</th><th>鏡面外凸 m</th><th>最小淨距</th></tr></thead><tbody>'+cells+'</tbody></table>' : '<p class="warn">未找到可檢核的軌跡。</p>'}
  ${missing.length ? '<p class="warn">隱藏或無結果的路徑　'+esc(missing.join('、'))+'</p>' : ''}
  ${unverified.length ? '<p class="warn">未能核對的原始組合　'+esc(unverified.join('、'))+'</p>' : ''}
  <h2>檢核範圍與限制</h2><p>建島時採用　${esc(island.refuge!.sources.join('、') || '範本概念輪廓，未依掃掠裁切')}</p>
  <small>依目前可見且完成的軌跡，以離散姿態間的車體凸包近似掃掠。原始組合依路徑及車種識別碼核對，幾何與車輛參數可能已變更。請另行核對車種、流向、行人等候及無障礙空間、視距與適用規範。此表僅供設計複核。</small>
  <footer><span>設計人員　　　　　　　　　</span><span>複核人員　　　　　　　　　</span></footer></body></html>`;
}
