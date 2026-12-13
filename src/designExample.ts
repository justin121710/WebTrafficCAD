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
