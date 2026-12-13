import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectError } from '../src/projectCheck';
import { buildCrossroadTemplate, defaultRoad } from '../src/templates';
import { defaultCorner } from '../src/threeCenter';

test('有效路口、三心轉角和舊版端點線段都可開啟', () => {
  assert.equal(projectError({ cad: { elements: [
    ...buildCrossroadTemplate({ ...defaultRoad, corner:defaultCorner }),
    { id: 'line', type:'white_solid', p1:{x:0,y:0}, p2:{x:5,y:10} },
  ] } }), '');
});

test('識別碼、座標、圓弧與庇護島來源損毀時在載入前回報物件序號', () => {
  const items = buildCrossroadTemplate({ ...defaultRoad, corner:defaultCorner });
  const curve = items.find(el => el.type === 'three_center_curve')!;
  for (const bad of [null, { ...curve, id: items[0].id }, { ...curve, R2:0 }, { ...curve, O1:{x:NaN, y:0} },
    { ...curve, points:[null] }, { ...curve, type:'island', refuge:{clearance:0.3} }]) {
    assert.match(projectError({ cad:{ elements: [items[0], bad] } }), /第 2 個物件/);
  }
});

test('無效底圖尺寸、重複軌跡及缺失來源鍵不會覆蓋既有專案', () => {
  const data = { cad:{elements:[]} };
  assert.match(projectError({ ...data, bgImage:{src:'image'} }), /底圖/);
  const path = { id:'same',source:{kind:'polyline',nodes:[]} };
  assert.match(projectError({ ...data, simulation:{version:2,paths:[path,path]} }), /第 2 條軌跡/);
  const bad = {id:'test',type:'island',points:[{x:0,y:0},{x:1,y:0},{x:1,y:1}],
    refuge:{clearance:0.3,sources:['直行'],sourceKeys:[]} };
  assert.match(projectError({ cad:{ elements:[bad] } }), /庇護島/);
});
