import { findVehicle } from './simulation/vehicles';

// Widths refer to the same cross section. The two edge strips are the
// outside clearances of the pair, not a second allowance between vehicles.
export const widthFields = {
  total: '控制線間總寬', fixed: '護欄等占寬合計', walk: '步行帶合計',
  divider: '實體分隔合計', side: '每側餘裕', meeting: '兩車間距',
  opposing: '對向車輛外寬', mirrors: '本車兩側額外外伸合計',
};
export type CrossSection = Record<keyof typeof widthFields,number>;
export const exampleSection:CrossSection = {
  total:5.2,fixed:0.5,walk:1.5,divider:0.2,side:0.3,meeting:0.5,opposing:2.1,mirrors:0,
};
export const sectionKeys = Object.keys(widthFields) as (keyof CrossSection)[];
export function validSection(value:unknown): value is CrossSection {
  if (!value || typeof value!=='object' || Array.isArray(value)) return false;
  const v=value as CrossSection;
  return sectionKeys.every(k=>Number.isFinite(v[k]) && v[k]>=0 && v[k]<=100)
    && v.total>0 && v.opposing>0;
}
const round=(x:number)=>Math.round(x*1e6)/1e6;
export function widthCheck(v:CrossSection) {
  if (!validSection(v)) throw new RangeError('斷面尺寸無效');
  const available=round(v.total-v.fixed-v.walk-v.divider);
  const rows=['aashto-p','aashto-su9','aashto-bus'].map(id=>{
    const {short,W}=findVehicle(id)!;
    const single=round(W+v.mirrors+2*v.side);
    const pair=round(single+v.opposing+v.meeting);
    return {short,W,single,pair,soloMargin:round(available-single),pairMargin:round(available-pair)};
  });
  return {available,rows};
}
