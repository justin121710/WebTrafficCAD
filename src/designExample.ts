import { emptyDoc, DEFAULT_DRIVE, PATH_COLORS, type SimPath } from './simulation/model';

// 用三條路徑示範掃掠聯集。用途為操作教學，未建立完整的交通流向配置。
export function refugeExample() {
  const path = (i: number, name: string, pts: number[][]): SimPath => ({
    id: 'demo-' + i, name, color: PATH_COLORS[i], vehicleIds: ['aashto-p'], visible: true, locked: false,
    drive: { ...DEFAULT_DRIVE }, source: { kind: 'polyline', nodes: pts.map(([x,y]) => ({ p:{x,y}, R:12, Ls:0 })) },
  });
  const doc = emptyDoc();
  doc.settings.display.showInCad = true;
  doc.paths = [
    path(0,'東向直行',[[-30,-6],[30,-6]]),
    path(1,'北向直行',[[-7,-30],[-7,30]]),
    path(2,'東向右轉',[[-30,5],[7,5],[7,-30]]),
  ];
  const boundary = [{x:-11,y:-10},{x:11,y:-10},{x:11,y:10},{x:-11,y:10}];
  return { doc, boundary };
}

// 街角教學案，座標以公尺計。東側進口向西，北側出口向北，採右側通行。
export function streetExample() {
  const {doc}=refugeExample();
  const nodes=[[[38,4],[-18,4]],[[4,-18],[4,38]],[[38,4],[4,4],[4,38]]];
  doc.paths=doc.paths.map((p,i)=>({...p,name:['西向直行','北向直行','東側進口右轉'][i],
    source:{kind:'polyline',nodes:nodes[i].map(([x,y])=>({p:{x,y},R:12,Ls:0}))}}));
  const line={type:'BuildingLine' as const,id:'demo-block',points:[{x:28,y:11},{x:11,y:11},{x:11,y:28}]};
  return {line,doc};
}

// 與離線包及瀏覽器驗收共用的八條前軸教學路徑。座標只對應預設「主次道路」。
export function junctionExample() {
  const doc=emptyDoc();
  for (const sign of [1,-1]) {
    const add=(name:string, points:number[][], R=12)=>{
      const i=doc.paths.length;
      doc.paths.push({
        id:'example-'+i, name, color:PATH_COLORS[i%PATH_COLORS.length], vehicleIds:['aashto-p'],
        visible:true, locked:false, drive:{...DEFAULT_DRIVE},
        source:{kind:'polyline',nodes:points.map(([x,y])=>({p:{x:x*sign,y:y*sign},R,Ls:0}))},
      });
    };
    const ew=sign===1?'東側':'西側',ns=sign===1?'北側':'南側';
    add(ew+'直行',[[33,4.3],[-33,4.3]]);
    add(ns+'直行',[[-2.8,33],[-2.8,-33]]);
    add(ew+'左轉',[[33,1.25],[-2.8,1.25],[-2.8,-33]],10);
    add(ew+'右轉',[[33,4.3],[2.8,4.3],[2.8,33]],8);
  }
  doc.settings.display={...doc.settings.display,poses:false,showInCad:true,wheelTracks:false,axleTracks:false};
  doc.settings.bufferM=0.3;
  const notes='教學路徑僅涵蓋四向直行、東西側進口左右轉。假設前軸右轉半徑 8 m、左轉半徑 10 m，僅用小客車。請另核對未納入的方向、車種、標線、等候及穿越衝突。';
  return {doc,notes};
}

// 四向各直、左、右。軌跡沿用主次道路車道中心。與 8 條的局部退讓練習分開。
export function wholeJunctionPaths() {
  const {doc}=junctionExample();
  for (const s of [1,-1]) for (const left of [true,false]) {
    const y=left?-4.3:4.3, R=left?10:8;
    const i=doc.paths.length;
    doc.paths.push({id:'example-'+i,name:(s===1?'北側':'南側')+(left?'左轉':'右轉'),
      color:PATH_COLORS[i%PATH_COLORS.length],vehicleIds:['aashto-p'],visible:true,locked:false,drive:{...DEFAULT_DRIVE},
      source:{kind:'polyline',nodes:[[-2.8,33],[-2.8,y],[left?33:-33,y]].map(([x,y])=>({p:{x:x*s,y:y*s},R,Ls:0}))}});
  }
  return doc;
}
