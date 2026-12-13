import Clipper from 'clipper-lib';
import type {Point2D as Pt} from './types';

// 拱端與直邊相切。弦高控制以公尺為單位，狹長與扁寬島體共用此幾何。
const chordError=0.0006;
export const DEFAULT_ISLAND_RADIUS=0.65;
export function capsule(x1:number,x2:number,y1:number,y2:number):Pt[] {
  if (y2-y1>x2-x1) return capsule(y1,y2,x1,x2).reverse().map(p=>({x:p.y,y:p.x}));
  const r=(y2-y1)/2, cy=(y1+y2)/2;
  const n=2*Math.ceil(Math.PI/(4*Math.acos(1-chordError/r)));
  const points:Pt[]=[];
  for (const sign of [1,-1]) {
    const x=sign===1?x2-r:x1+r;
    for (let i=0;i<=n;i++) {
      const angle=Math.PI*(i/n-0.5);
      const p={x:x+sign*r*Math.cos(angle),y:cy+sign*r*Math.sin(angle)};
      if (points.length && Math.hypot(p.x-points.at(-1)!.x,p.y-points.at(-1)!.y)<0.001) continue;
      points.push(p);
    }
  }
  if (Math.hypot(points[0].x-points.at(-1)!.x,points[0].y-points.at(-1)!.y)<0.001) points.pop();
  return points;
}

// 以局部微米整數對掃掠差集作圓盤開運算。先求滾圓圓心可行範圍，再向外滾回。
// 遇到狹頸分裂或內縮消失時縮小半徑，不拼接孤島。最終輪廓仍須和原區域取交集。
export function rollInside(points:Pt[],maxRadius:number) {
  const origin=points[0], scale=1e6;
  const path=points.map(p=>({X:Math.round((p.x-origin.x)*scale),Y:Math.round((p.y-origin.y)*scale)}));
  if (path.some(p=>Math.max(Math.abs(p.X),Math.abs(p.Y))>1e13)) return null;
  function offset(poly:Clipper.Path,delta:number) {
    const op=new Clipper.ClipperOffset(2,Math.min(chordError*scale,Math.abs(delta)*0.002));
    op.AddPath(poly,Clipper.JoinType.jtRound,Clipper.EndType.etClosedPolygon);
    const result:Clipper.Paths=[];
    op.Execute(result,delta);
    return result;
  }
  for (let r=Math.round(maxRadius*scale);r>=1000;r=Math.floor(r/2)) {
    const center=offset(path,-r);
    if (center.length!==1) continue;
    const shape=offset(center[0],r-300);
    if (shape.length!==1) continue;
    const clean=Clipper.Clipper.CleanPolygon(shape[0],140);
    if (clean.length<3) continue;
    return {radius:r/scale,points:clean.map(({X,Y})=>({x:origin.x+X/scale,y:origin.y+Y/scale}))};
  }
  return null;
}
