import {linkText,fit,fitLabels,targetDiameter,type WaitingRule,type Room} from './waiting';
import {allowed,waitingIssue,distanceText,issueLabels,type AuditInput,type AuditReport,type AuditRow} from './clearanceAudit';
import {drawingShapes} from './placement';
import {renderPrimitives} from './renderPrimitives';
import {bboxOf,bboxOverlap} from './simulation/geom';
import type {Point2D as Pt} from './types';

export const auditColors={intrusion:'#ff8974',clearance:'#ffd078',invalid:'#c3adf9',clear:'#86dfca',unassessed:'#b5cad9'};
export const numberOf=(row:AuditRow)=>String(row.index).padStart(2,'0');

export function auditView(report:AuditReport, focus?:AuditRow, selectedPath?:string, space=false) {
  const issues=report.rows.filter(r=>r.kind!=='clear');
  const targets=focus ? [focus] : issues.length ? issues : report.rows;
  const points=targets.flatMap(r=>!focus && r.hits.length ? r.hits.map(h=>h.at) : r.points.length ? r.points : [r.center]);
  // 試放前後共用相同範圍，避免換圖時尺度或圓心跳動造成誤判。
  if (space && focus && report.rule) {
    const radius=targetDiameter(report.rule)/2;
    for (const room of [focus.room,focus.proposal?.room]) {
      if (!room) continue;
      const {x,y}=room.center;
      points.push({x:x-radius,y:y-radius},{x:x+radius,y:y+radius});
    }
  }
  const b=bboxOf(points.length ? points : [{x:0,y:0}]);
  const w=1100, h=672;
  const target=focus?.hits.find(c=>c.key===selectedPath);
  const large=!!target && Math.max(b.maxX-b.minX,b.maxY-b.minY)>30;
  const center=large ? target.at : {x:(b.maxX+b.minX)/2,y:(b.maxY+b.minY)/2};
  const zoom=space ? Math.min(380,(w-170)/(b.maxX-b.minX+0.25),(h-110)/(b.maxY-b.minY+0.25)) : large ? 44 : Math.min(105,(w-160)/(b.maxX-b.minX+6),(h-136)/(b.maxY-b.minY+6));
  const xy=(x:number,y:number)=>({x:w/2+(x-center.x)*zoom,y:h/2-(y-center.y)*zoom});
  const bounds={minX:center.x-w/(2*zoom),minY:center.y-h/(2*zoom),maxX:center.x+w/(2*zoom),maxY:center.y+h/(2*zoom)};
  return {w,h,zoom,xy,bounds};
}

export function drawAudit(canvas:HTMLCanvasElement,input:AuditInput,report:AuditReport,
    active?:AuditRow,detail=false,pathKey?:string,print=false,roomMode?:'current'|'proposed') {
  const {w,h,zoom,xy,bounds}=auditView(report,detail ? active : undefined,roomMode?undefined:pathKey,!!roomMode);
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#111923';
  ctx.fillRect(0,0,w,h);
  ctx.globalAlpha=detail ? 0.33 : 0.55;
  renderPrimitives(ctx,drawingShapes(input.elements),{zoom,w2s:xy});
  ctx.globalAlpha=1;
  function trace(points:Pt[],closed=true) {
    points.forEach((p,i)=>{
      const u=xy(p.x,p.y);
      if (i===0) ctx.moveTo(u.x,u.y);
      else ctx.lineTo(u.x,u.y);
    });
    if (closed) ctx.closePath();
  }
  const order=[...input.paths].sort((a,b)=>Number(a.key===pathKey)-Number(b.key===pathKey));
  for (const p of order) {
    const highlight=pathKey===p.key && !roomMode;
    ctx.fillStyle=highlight ? '#54bcf381' : '#6086ac1f';
    ctx.beginPath();
    for (const hull of p.hulls) if (bboxOverlap(hull.bbox,bounds)) trace(hull.pts);
    ctx.fill();
    if (highlight) {
      ctx.beginPath();trace(p.guide,false);
      ctx.strokeStyle='#9edbff';ctx.lineWidth=2.5;ctx.setLineDash([13,9]);ctx.stroke();ctx.setLineDash([]);
    }
  }
  for (const row of report.rows) {
    const selected=active?.id===row.id;
    if (row.kind==='clear' && !selected || !row.points.length) continue;
    const color=auditColors[row.kind];
    ctx.beginPath();trace(row.points,row.closed);
    if (row.closed) {ctx.fillStyle=color+'55';ctx.fill();}
    ctx.lineWidth=selected ? 4 : 2;
    ctx.strokeStyle=color;
    if (detail && selected && row.proposal && roomMode!=='current') ctx.setLineDash([10,6]);
    ctx.stroke();ctx.setLineDash([]);
    if (selected && detail && row.proposal && roomMode!=='current') {
      ctx.beginPath();trace(row.proposal.points);
      ctx.fillStyle='#207e70';ctx.strokeStyle='#73ffe6';ctx.lineWidth=3;ctx.fill();ctx.stroke();
    }
    if (selected && detail && roomMode && row.room) {
      const room=roomMode==='proposed' && row.proposal ? row.proposal.room : row.room;
      drawRoom(ctx,xy(room.center.x,room.center.y),room,zoom,report.rule);
      for (const edge of row.link?.edges??[]) {
        const {span}=roomMode==='current'?edge.now:edge.after??edge.now;
        ctx.lineWidth=7;
        ctx.beginPath();trace([edge.start,edge.end],false);ctx.strokeStyle='#ff956a';ctx.stroke();
        if (span) {ctx.beginPath();trace(span,false);ctx.strokeStyle='#82daff';ctx.stroke();}
      }
    }
    if (selected && detail && !roomMode) {
      const hit=row.hits.find(hit=>hit.key===pathKey);
      if (hit) {
        const pos=xy(hit.at.x,hit.at.y);
        ctx.lineWidth=4;ctx.strokeStyle='#fff';
        ctx.beginPath();ctx.arc(pos.x,pos.y,11,0,Math.PI*2);ctx.stroke();
        ctx.fillStyle=color;ctx.fill();
      }
    }
    if (print && !detail && row.kind!=='clear') {
      const p=row.hits[0]?.at ?? row.center, pos=xy(p.x,p.y);
      ctx.beginPath();ctx.arc(pos.x,pos.y,21,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
      ctx.fillStyle='#071525';ctx.font='bold 21px sans-serif';ctx.textAlign='center';ctx.fillText(numberOf(row),pos.x,pos.y+7);
    }
  }
  const scale=[0.1,0.2,0.5,1,2,5,10,20,50,100,200,500,1000].filter(d=>d*zoom<175).at(-1) ?? 0.5;
  ctx.fillStyle='#101824c9';ctx.fillRect(12,h-77,195,66);
  ctx.fillStyle='#edf4fb';ctx.textAlign='left';ctx.font='23px sans-serif';
  ctx.fillText(scale+' m',21,h-41);ctx.fillRect(21,h-30,scale*zoom,4);
}

function drawRoom(ctx:CanvasRenderingContext2D,p:Pt,room:Room,zoom:number,rule?:WaitingRule) {
  const status=fit(room,rule);
  const color=status==='short'?'#ff987a':status==='uncertain'?'#ffdc7f':'#d6fff7';
  const ring=(diameter:number,stroke:string,dashes:number[],fill:string)=>{
    ctx.beginPath();ctx.arc(p.x,p.y,zoom*diameter/2,0,2*Math.PI);
    ctx.fillStyle=fill;ctx.fill();ctx.lineWidth=3;ctx.strokeStyle=stroke;ctx.setLineDash(dashes);ctx.stroke();ctx.setLineDash([]);
  };
  ctx.save();
  ring(room.diameter,'#f5fff9',[],'#d7fff518');
  if (rule) {
    if (rule.ring) ring(targetDiameter(rule),color,[4,7],'#00000000');
    ring(rule.diameter,status==='fits'?'#52f6de':color,[12,6],status==='fits'?'#2dd4bf55':'#ff65452d');
  }
  const radius=room.diameter*zoom/2;
  ctx.strokeStyle='#fff';ctx.lineWidth=2;
  ctx.beginPath();
  for (const x of [p.x-radius,p.x+radius]) {ctx.moveTo(x,p.y-7);ctx.lineTo(x,p.y+7);}
  ctx.moveTo(p.x-radius,p.y);ctx.lineTo(p.x+radius,p.y);ctx.stroke();
  ctx.font='bold 25px sans-serif';ctx.textAlign='center';
  const label='Ø '+room.diameter.toFixed(3)+' m',width=ctx.measureText(label).width+24;
  const x=Math.max(width/2+4,Math.min(ctx.canvas.width-width/2-4,p.x));
  ctx.fillStyle='#0b1d2bf5';ctx.fillRect(x-width/2,p.y-18,width,36);
  ctx.fillStyle=color;ctx.fillText(label,x,p.y+9);
  ctx.restore();
}

function waitingReport(input:AuditInput,report:AuditReport) {
  const rule=report.rule,rows=report.rows.filter(r=>r.waiting);
  if (!rows.length) return '';
  const missed=rows.filter(r=>waitingIssue(r,rule));
  const rowsWithRoom=rows.filter(r=>r.room);
  const example=missed.find(r=>r.proposal) ?? rowsWithRoom.find(r=>r.proposal) ?? rowsWithRoom[0];
  function picture(row:AuditRow,preview:boolean) {
    const canvas=document.createElement('canvas');
    drawAudit(canvas,input,report,row,true,undefined,true,preview?'proposed':'current');
    return `<figure style="flex:1"><img src="${canvas.toDataURL()}" alt="試放圖"><figcaption>${numberOf(row)}　${row.label} · ${preview?'裁切試算':'現況'}</figcaption></figure>`;
  }
  function cell(room?:Room) {
    return room ? room.diameter.toFixed(3)+' m · '+fitLabels[fit(room,rule)] : '—';
  }
  const sortKey=(r:AuditRow)=>Number(!waitingIssue(r,rule));
  rows.sort((a,b)=>sortKey(a)-sortKey(b)||a.index-b.index);
  return `<section style="${report.used?'break-before:page':''}"><h2>島體與行人等候區　／　平面試放</h2>
    <p>${rule?'淨圓直徑 '+rule.diameter.toFixed(3)+' m，單側留設 '+rule.ring.toFixed(3)+' m，需容納直徑 '+targetDiameter(rule).toFixed(3)+' m。專案自訂條件，非規範值。':'未指定試放條件，僅量測可容納圓。'}
    ${rule?.keepCrossing?'保留行穿線全寬銜接。':''}共 ${rows.length} 處，${missed.length} 處需檢討，${missed.filter(r=>r.proposal).length} 處暫停批次裁切。</p>
    ${example?'<div style="display:flex;gap:10px;break-inside:avoid">'+picture(example,false)+(example.proposal?picture(example,true):'')+'</div>':''}
    <p>白實線為輪廓內可放入的圓，直徑向下取至毫米。${rule?'長虛線為試放淨圓。'+(rule.ring?'點線為外加留設。':''):''}
    共邊指行穿線端部最長連續接觸長度，優先列裁切後的數值。僅檢查單一平面位置，未扣除桿件、坡道、緣石、車流或其他占用，無法據此推算通道淨寬、等候容量或無障礙可達性。臨界或輪廓無效請複核。</p>
    <table><thead><tr><th>編號與對象</th><th>現況容納直徑</th><th>建議容納直徑</th><th>批次裁切</th><th>共邊／全寬</th></tr></thead><tbody>
    ${rows.map(r=>'<tr'+(waitingIssue(r,rule)?' style="background:#fff0e2;color:#893b13"':'')+'><td>'+numberOf(r)+'　'+r.label+'</td><td>'+cell(r.room)+'</td><td>'+cell(r.proposal?.room)+'</td><td>'+(!r.room?'輪廓待複核':r.proposal?allowed(r,rule)?'可勾選':'暫停':'—')+'</td><td>'+(linkText(r.link)||'—')+'</td></tr>').join('')}
    </tbody></table></section>`;
}

export function printableAudit(input:AuditInput,report:AuditReport,name:string) {
  const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const canvas=document.createElement('canvas');
  if (report.used) drawAudit(canvas,input,report,undefined,false,undefined,true);
  const paths=new Map(input.paths.map(p=>[p.key,p]));
  const flagged=report.rows.filter(r=>r.kind!=='clear');
  const table=report.rows.map(r=>{
    const next=r.proposal;
    const details=r.hits.map(h=>{
      const p=paths.get(h.key)!;
      return esc(p.name+' · '+p.vehicle)+'<br>'+issueLabels[h.severity]+
        (h.firstStation===null?'':'　距路徑起點約 '+h.firstStation.toFixed(2)+' m');
    });
    return '<tr><td>'+numberOf(r)+'　'+r.label+'<small>'+esc(r.id)+'</small></td>'+
      '<td>'+issueLabels[r.kind]+'<small>要求 '+r.required.toFixed(3)+' m</small></td>'+
      '<td>'+(r.kind==='invalid'?'—':distanceText(r.minimum,r.required))+'<small>'+(r.area==null?'':r.area.toFixed(3)+' m²')+'</small></td>'+
      '<td>'+(next ? distanceText(next.minimum,r.required)+'<small>'+next.area.toFixed(3)+' m²</small>' : '—')+'</td>'+
      '<td>'+details.join('<hr>')+(r.reason?'<small>'+esc(r.reason)+'</small>':'')+'</td></tr>';
  }).join('');
  const heading=report.used?'全圖實體淨距檢核':'等候空間量測';
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
    <title>${esc(name)}｜${heading}</title>
    <style>
    @page{size:A4;margin:15mm}body{font:13px/1.5 system-ui,sans-serif;color:#213945;max-width:900px;margin:20px auto;overflow-wrap:anywhere}
    header{border-top:3px solid #067567;padding:9px 0;display:flex;justify-content:space-between;color:#397062}
    h1{font-size:24px;margin:10px 0}h2{font-size:17px;margin:18px 0 7px}img{width:100%;display:block}
    figure{margin:15px 0;break-inside:avoid}small,figcaption{display:block;font-size:11px;color:#4a626d}
    td,th{text-align:left;vertical-align:top;padding:7px 5px;border-bottom:1px solid #c8d6dd}th{background:#e4f1f0}
    table{width:100%;table-layout:fixed;border-collapse:collapse}td:last-child,th:last-child{width:26%}tr{break-inside:avoid}
    hr{border:0;border-top:1px solid #cad1db}aside{padding:10px;background:#fff1dc;color:#87391e}
    @media print{section td,section th{padding:3px 4px}section td:last-child,section th:last-child{width:22%}
    body{margin:0;font-size:11px}h2{break-after:avoid}small{font-size:10px}}
    </style><header><b>WebTrafficCAD　／　實體淨距</b><span>${new Date().toISOString().slice(0,16).replace('T',' ')} UTC</span></header>
    <h1>${esc(name)}　${heading}</h1>
    ${!report.used ? '<aside>未納入可用軌跡，未檢核車輛淨距。'+esc(report.unavailable.join('、'))+'</aside>' : `
    <p>納入 ${report.used} 組路徑與車種　／　${report.rows.length} 個實體　／　${flagged.length} 處待處理　／　${flagged.filter(r=>r.proposal).length} 處有裁切建議</p>
    ${report.unavailable.length ? '<aside>檢核不完整。未納入 '+esc(report.unavailable.join('、'))+'</aside>' : ''}
    <figure><img src="${canvas.toDataURL()}" alt="全圖衝突位置"><figcaption>紅色為侵入或接觸，黃色為淨距不足，紫色為無法檢核。編號對應下表。</figcaption></figure>
    <h2>計算範圍與假設</h2><p>${esc(input.paths.map(p=>p.name+' · '+p.vehicle).join('、'))}</p>
    <p>全圖實體含隱藏圖層。各實體採本次要求 ${report.gap.toFixed(3)} m 與原設計淨距中較大值。以離散車體凸包近似掃掠。建議值尚未套用，須另核對漏列流向、標線、視距、行人等候與無障礙銜接。</p>
    <h2>逐項現況與建議裁切後的試算</h2>
    <table><thead><tr><th>編號與對象</th><th>狀態</th><th>現況</th><th>建議</th><th>衝突路徑與備註</th></tr></thead><tbody>${table}</tbody></table>`}
    ${waitingReport(input,report)}</html>`;
}
