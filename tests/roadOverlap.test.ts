import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roadOverlap } from '../src/roadOverlap';
import { buildCrossroadTemplate, defaultRoad } from '../src/templates';
import { drawingShapes, placeDrawing } from '../src/placement';
import { roadEnds, connectRoad } from '../src/roadConnection';
import { LAYERS, Primitive } from '../src/markings';

const origin = { x: 0, y: 0 };
const line = (x: number, y: number, x2: number, y2: number, layer = LAYERS.white_dashed.name): Primitive => ({
  kind: 'line', layer, width: 0.1, color: 'white', pts: [{ x, y }, { x: x2, y: y2 }],
});
const check = (shapes: Primitive[], degrees = 0) =>
  roadOverlap(shapes, defaultRoad, defaultRoad, origin, degrees);

test('裁切穿越新路幅的長線，排除外框空角、邊界接觸及輔助圖層', () => {
  const result = check([line(22, -90, 22, 90), line(20, 23, 25, 24), line(15, 7, 30, 7),
    line(44.5, 0, 60, 0), line(-1, 0, 1, 0, LAYERS.guide.name)]);
  assert.equal(result.length, 1);
  const part = result[0];
  assert.ok(part.kind === 'line');
  assert.deepEqual(part.pts, [{ x: 22, y: -7 }, { x: 22, y: 7 }]);
  assert.equal(part.color, 'red');
  assert.ok(check([line(-3, 7, 3, 7)]).length);
});

test('旋轉後依實際路幅檢查，東西向與南北向寬度各自生效', () => {
  const corner = line(20, 20, 21, 21);
  assert.equal(check([corner]).length, 0);
  assert.equal(check([corner], 45).length, 1);
  const north = { ...defaultRoad, lanes: 3 };
  const parts = roadOverlap([line(9, 25, 9, 30), line(25, 9, 30, 9)], defaultRoad, north, origin, 0);
  assert.equal(parts.length, 1);
  assert.ok(parts[0].kind === 'line' && parts[0].pts[0].x === 9);
});

test('路幅位於既有面狀鋪面內部也能檢出，扣除內部孔洞', () => {
  const square = (r: number) => [{ x: -r, y: -r }, { x: r, y: -r }, { x: r, y: r }, { x: -r, y: r }];
  const pavement: Primitive = { kind: 'poly', pts: square(80), layer: LAYERS.Sidewalk.name, fill: 'gray' };
  assert.ok(check([pavement]).some(p => p.kind === 'poly'));
  assert.deepEqual(check([{ ...pavement, holes: [square(50)] }]), []);
});

test('延伸段納入檢查，四個旋轉路端在接縫處不誤報', () => {
  const existing = placeDrawing(buildCrossroadTemplate(), { x: -130.5, y: 15.2 }, 33);
  const ends = roadEnds(existing);
  assert.equal(ends.length, 4);
  for (const source of ends) {
    const { center, degrees } = connectRoad(source, buildCrossroadTemplate(), 72)!;
    const shapes = drawingShapes(existing);
    const checkGap = (gap: number) => roadOverlap(shapes, defaultRoad, defaultRoad, center, degrees, gap);
    assert.deepEqual(checkGap(72), []);
    const { x, y } = source.axis.points[1];
    const px = x + source.direction.x * 30, py = y + source.direction.y * 30;
    shapes.push(line(px, py, px + 1, py + 1));
    assert.deepEqual(checkGap(0), []);
    assert.equal(checkGap(72).length, 1);
  }
});

test('三心曲線內側新增路幅會檢出舊標線與庇護島，弧外空地不誤報', () => {
  const plan = buildCrossroadTemplate({ ...defaultRoad, corner: { R1:30,R2:10,R3:30,angle1:15,angle3:15 } });
  const patch: Primitive = { kind:'poly', layer:LAYERS.refuge.name, fill:'gray',
    pts:[{x:8,y:8},{x:9,y:8},{x:9,y:9},{x:8,y:9}] };
  const shapes = [patch, line(8,8,12,12),line(17,17,20,20)];
  assert.equal(check(shapes).length,0);
  const overlaps = roadOverlap(shapes,defaultRoad,defaultRoad,origin,0,0,plan);
  assert.equal(overlaps.filter(p => p.kind === 'poly').length,1);
  const lines = overlaps.filter(p => p.kind === 'line');
  assert.equal(lines.length,1);
  assert.ok(lines[0].pts[1].x > 9 && lines[0].pts[1].x < 12);
});
