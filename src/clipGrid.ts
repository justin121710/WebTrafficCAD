import Clip from 'clipper-lib';
import type {Point2D as Pt} from './types';
type Region=Pt[][];

// 在公尺座標的局部原點，以微米整數執行布林運算。所有輸入實心環均調整為同方向，
// 避免重複掃掠在偶奇填充下互相抵消。結果使用多邊形樹保留所有內孔。
export function grid(origin:Pt) {
  const scale=1e6;
  const path=(pts:Pt[])=>pts.map(p=>({X:Math.round((p.x-origin.x)*scale),Y:Math.round((p.y-origin.y)*scale)}));
  const open=(p:Clip.Path)=>p.map(({X,Y})=>({x:origin.x+X/scale,y:origin.y+Y/scale}));
  function solids(rings:Pt[][]) {
    return rings.map(ps=>{
      const p=path(ps);
      if(!Clip.Clipper.Orientation(p)) p.reverse();
      return p;
    });
  }
  function op(a:Clip.Paths,b:Clip.Paths,type:Clip.ClipType) {
    const c=new Clip.Clipper(),solution=new Clip.PolyTree();
    if (!a.length) return [];
    c.StrictlySimple=true;
    c.AddPaths(a,Clip.PolyType.ptSubject,true);
    if (b.length) c.AddPaths(b,Clip.PolyType.ptClip,true);
    if (!c.Execute(type,solution,Clip.PolyFillType.pftNonZero,Clip.PolyFillType.pftNonZero))
      throw new Error('路口差集計算失敗，請檢查邊界。');
    return Clip.JS.PolyTreeToExPolygons(solution).map(ex=>[open(ex.outer),...ex.holes.map(open)]);
  }
  function union(shapes:Pt[][]) {
    // Consecutive sampled hulls overlap heavily. Union short runs first to avoid
    // a quadratic active-edge list on junctions with multiple vehicle types.
    let rings=solids(shapes);
    if (rings.length>3000) {
      const chunks:Clip.Paths=[];
      for (let i=0;i<rings.length;i+=48) {
        const run=op(rings.slice(i,i+48),[],Clip.ClipType.ctUnion);
        if (!run.length) throw new Error('掃掠分批合併失敗。');
        for (const region of run) chunks.push(...region.map(path));
      }
      rings=chunks;
    }
    const merged=op(rings,[],Clip.ClipType.ctUnion);
    if (!merged.length) throw new Error('無法合併占用區域，請檢查圖面。');
    return merged;
  }
  function partition(left:Region[],shapes:Pt[][]) {
    if (!shapes.length || !left.length) return {occupied:[] as Region[],left};
    const subject=left.flatMap(p=>p.map(path));
    const merged=union(shapes);
    const clip=merged.flatMap(p=>p.map(path));
    return {occupied:op(subject,clip,Clip.ClipType.ctIntersection),left:op(subject,clip,Clip.ClipType.ctDifference)};
  }
  return {partition,op,solids,path,union};
}
