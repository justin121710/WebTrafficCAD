import { buildCorner, cornerError, cornerReport, type CornerParameters } from './threeCenter';
import { CadElement, Point2D } from './types';

let seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

const line = (type: string, pts: [number, number][], extra: Record<string, any> = {}): CadElement => {
  const P = pts.map(([x, y]) => ({ x, y }));
  return { id: uid(type), type, points: P, cpLeft: P.map(p => ({ ...p })), cpRight: P.map(p => ({ ...p })), minRadius: 999, isValid: true, ...extra } as any;
};

export interface RoadOptions {
  /** 每方向車道數 */
  lanes: number;
  /** 車道寬（m） */
  laneWidth: number;
  /** 路段長度（自路口邊緣起算，m） */
  armLength: number;
}

export interface CrossroadOptions extends RoadOptions {
  northSouth?: RoadOptions;
  corner?: CornerParameters;
  motoBox?: boolean;
  arrows?: boolean;
  title?: boolean;
}

export const defaultRoad: RoadOptions = { lanes: 2, laneWidth: 3.5, armLength: 36 };

export function validRoad(r: RoadOptions) {
  return Number.isInteger(r.lanes) && r.lanes >= 1 && r.lanes <= 6 &&
    r.laneWidth >= 2.5 && r.laneWidth <= 5 && r.armLength >= 32 && r.armLength <= 300;
}

/** 各路臂終點維持不變，行穿線與停止線必須退到較遠的切點以外。 */
export function templateCorner(o: CrossroadOptions) {
  if (!o.corner) return { error: '', report: null };
  const error = cornerError(o.corner, 90);
  if (error) return { error, report: null };
  const sample = buildCorner('', { pi: { x: 0, y: 0 }, heading: 180, turn: 90, left: false }, o.corner)!;
  const report = cornerReport(sample);
  const stop = Math.max(1.5, report.t1, report.t2) + 5.5 + (o.motoBox === false ? 0 : 3);
  const required = stop + (o.arrows === false ? 1 : 6) - 1.5;
  if (Math.min(o.armLength, o.northSouth?.armLength ?? o.armLength) < required) {
    return { error: `轉角與標線空間不足。請將兩向路段長增至至少 ${Math.ceil(required * 100) / 100} m，或縮小半徑。`, report };
  }
  return { error: '', report };
}

/**
 * 十字路口範本：雙向各 N 車道、停止線、行人穿越道、指向線、機車停等區。
 * 行人穿越道寬 4 m；機車停等區前緣距行人穿越道 1 m、深 3 m，汽車停止線在其後。
 */
export function buildCrossroadTemplate(o: CrossroadOptions = defaultRoad): CadElement[] {
  const els: CadElement[] = [];
  const vertical = o.northSouth ?? o;
  if (!validRoad(o) || !validRoad(vertical)) throw new RangeError('路段尺寸超出範本範圍');
  const halfWidth = (r: RoadOptions) => r.lanes * r.laneWidth;
  const { error, report } = templateCorner(o);
  if (error) throw new RangeError(error);
  const cw = 4;
  const motoDepth = o.motoBox === false ? 0 : 3;

  // 四個方向（以旋轉角表示）：東、北、西、南
  const rot = (k: number, x: number, y: number): [number, number] => {
    // 整數倍直角直接交換座標，避免軸線端點帶入三角函數誤差。
    switch (k) {
      case 1: return [-y, x];
      case 2: return [-x, -y];
      case 3: return [y, -x];
      default: return [x, y];
    }
  };
  const pt = (k: number, x: number, y: number): Point2D => { const [a, b] = rot(k, x, y); return { x: a, y: b }; };

  for (let k = 0; k < 4; k++) {
    const road = k % 2 ? vertical : o;
    const half = halfWidth(road);
    // 路臂起點取決於相交道路的寬度
    const vertex = halfWidth(k % 2 ? o : vertical);
    const edge = vertex + Math.max(1.5, report?.t1 ?? 0, report?.t2 ?? 0);
    const motoFront = edge + 0.5 + cw + 1;
    const stop = motoFront + motoDepth;
    const far = vertex + 1.5 + road.armLength;
    // 中心線、車道線、邊線（沿 +x 方向的路臂，旋轉 k×90°）
    els.push(line('yellow_double', [rot(k, stop, 0), rot(k, far, 0)]));
    for (let i = 1; i < road.lanes; i++) {
      els.push(line('white_dashed', [rot(k, stop, i * road.laneWidth), rot(k, far, i * road.laneWidth)]));
      els.push(line('white_dashed', [rot(k, edge + 0.5 + cw + 0.5, -i * road.laneWidth), rot(k, far, -i * road.laneWidth)]));
    }
    els.push(line('white_solid', [rot(k, vertex + (report?.t1 ?? 1.5), half), rot(k, far, half)]));
    els.push(line('white_solid', [rot(k, vertex + (report?.t2 ?? 1.5), -half), rot(k, far, -half)]));
    if (o.corner) {
      els.push(buildCorner(uid('curve'), {
        pi: pt(k, vertex, half), heading: k * 90 + 180, turn: 90, left: false,
      }, o.corner)!);
    }
    // 進口道：往路口行駛方向為 -x，靠右行駛時其右側為 +y，因此進口車道位於 y ∈ (0, half)
    els.push(line('stop_line', [rot(k, stop, 0.2), rot(k, stop, half)]));
    // 行人穿越道（跨整個路幅）
    els.push({
      id: uid('crosswalk'), type: 'crosswalk',
      pA1: pt(k, edge + 0.5, -half), pA2: pt(k, edge + 0.5, half),
      pB1: pt(k, edge + 0.5 + cw, -half), pB2: pt(k, edge + 0.5 + cw, half),
      stripeWidth: 0.4, stripeGap: 0.4,
    } as any);
    // 機車停等區（汽車停止線與行人穿越道之間）
    if (motoDepth) els.push({ id: uid('moto'), type: 'moto_box', p1: pt(k, motoFront, half), p2: pt(k, motoFront, 0.3), depth: motoDepth } as any);
    // 指向線：各進口車道
    if (o.arrows !== false) for (let i = 0; i < road.lanes; i++) {
      const c = pt(k, Math.min(stop + 18, far - 3), (i + 0.5) * road.laneWidth);
      const heading = (k * Math.PI) / 2 + Math.PI; // 朝向路口
      const type = road.lanes === 1 ? 'straight' : i === 0 ? 'straight_left' : i === road.lanes - 1 ? 'straight_right' : 'straight';
      els.push({ id: uid('arrow'), type: 'road_arrow', p: c, arrowType: type, length: 5, angle: heading - Math.PI / 2 } as any);
    }
  }
  if (o.title !== false) {
    const far = halfWidth(vertical) + 1.5 + o.armLength;
    const label = o.lanes === vertical.lanes ? `雙向各 ${o.lanes} 車道` : `東西向各 ${o.lanes}、南北向各 ${vertical.lanes} 車道`;
    els.push({ id: uid('text'), type: 'text', p: { x: -far + 10, y: halfWidth(o) + (report ? Math.max(report.t1, report.t2) : 0) + 6 }, text: `十字路口範本（${label}）`, fontSize: 1.6 } as any);
  }
  return els;
}
