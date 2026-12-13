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
