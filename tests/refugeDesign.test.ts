import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refugeExample } from '../src/designExample';
import { SimStore } from '../src/simulation/store';
import { reviewRefuge } from '../src/refugeReview';
import { projectError } from '../src/projectCheck';
import { transformSelection } from '../src/transform';
import { buildObstacles } from '../src/simulation/obstacles';
import { computeQuantities } from '../src/markings';
import { compareRefuges, omittedSources, refugeComparisonCsv, refugeDesign, replaceRefuge, sameDesign, selectedSources } from '../src/refugeDesign';
import type { IslandElement, RefugeSnapshot } from '../src/types';

const points = [{x:0,y:0},{x:2,y:0},{x:0,y:1}];
const a: IslandElement = { type:'island', id:'test', designVehicle:'passenger', laneWidth:0, hasHatching:false,
  points, cpLeft:points, cpRight:points, refuge:{clearance:0.3,sources:[],boundary:refugeExample().boundary} };
const b: RefugeSnapshot = {points:[{x:-9,y:0},{x:-5,y:0},{x:-5,y:2},{x:-9,y:2}],
  refuge:{clearance:0.6,sources:[],boundary:[{x:-12,y:-12},{x:12,y:-12},{x:12,y:12},{x:-12,y:12}]}};

test('重算後僅一個圖面實體，換回手調控制點，多次交換不堆疊歷史', () => {
  let island = replaceRefuge(a,b);
  assert.equal(island.id,a.id);
  assert.equal(island.cpLeft, undefined);
  assert.equal(island.cpRight, undefined);
  assert.equal(computeQuantities([island])[0].area,8);
  assert.equal(buildObstacles([island],{islandIsHard:false}).length,1);
  const original = JSON.stringify(island);
  for (let i=0; i<10; i++) {
    island = replaceRefuge(island, island.previousRefuge!);
    assert.ok(sameDesign(a,island));
    island = replaceRefuge(island, island.previousRefuge!);
    assert.equal(JSON.stringify(island),original);
  }
});

test('移動、旋轉和複製同步轉換兩版輪廓和各自的圈選範圍', () => {
  const source = replaceRefuge(a,b);
  const [copy] = transformSelection([source], {dx:2,dy:1,degrees:90,pivot:{x:0,y:0},copies:1}) as IslandElement[];
  assert.notEqual(copy.id,source.id);
  assert.deepEqual(copy.refuge?.boundary?.[0],{x:14,y:-11});
  assert.deepEqual(copy.previousRefuge?.refuge.boundary?.[0],{x:12,y:-10});
  assert.deepEqual(copy.previousRefuge?.cpLeft?.[1],{x:2,y:3});
  assert.deepEqual(copy.points[0],{x:2,y:-8});
  assert.deepEqual(source.previousRefuge?.cpLeft?.[1],{x:2,y:0});
  assert.deepEqual(source.refuge?.boundary?.[0],{x:-12,y:-12});
});

test('保留明確排除的組合，新車種預設加入，改名不漏算，移除時可追溯', () => {
  const sim = new SimStore();
  const { doc, boundary } = refugeExample();
  sim.load(doc);
  const original = sim.getResults();
  const d = refugeDesign(boundary,0.3,0,original,original.slice(1));
  doc.paths[1].name='改名';
  doc.paths[2].vehicleIds.push('ref-scooter');
  sim.load(doc);
  const entries = sim.getResults();
  assert.deepEqual(selectedSources(d, entries), ['demo-1|aashto-p','demo-2|aashto-p','demo-2|ref-scooter']);
  assert.deepEqual(omittedSources(d,entries),[]);
  assert.deepEqual(omittedSources(d,entries.filter(e => e.pathId !== 'demo-1')),[d.sources[0]]);
  const hidden = entries.slice(1);
  const next = refugeDesign(boundary,0.5,0,hidden,hidden,d);
  assert.deepEqual(next.excludedKeys,d.excludedKeys);
});

test('兩案依識別碼對應當前模擬，警示排序改變仍可逐組比較，CSV 保護路徑名稱', () => {
  const sim = new SimStore();
  const { doc } = refugeExample();
  doc.paths[1].name='=5+"警示",北向';
  sim.load(doc);
  const entries = sim.getResults();
  const current = reviewRefuge({...a,cpLeft:undefined,cpRight:undefined},doc,entries);
  const proposed = reviewRefuge(replaceRefuge(a,b),doc,entries);
  const result = compareRefuges(current,proposed);
  assert.equal(result.rows[0].to.entry.pathId,'demo-1');
  assert.ok(result.rows[0].to.warning);
  assert.ok(result.rows.every(r => r.from.entry.key === r.to.entry.key));
  assert.equal(result.changes[0].change,7);
  const csv = refugeComparisonCsv(result,'候選');
  assert.match(csv,/"'=5\+""警示"",北向/);
  assert.match(csv,/侵入或接觸/);
});

test('可讀取無圈選資料的舊版，拒絕損毀的前版邊界和控制點', () => {
  const load = (el: unknown) => projectError({cad:{elements:[el]}});
  const revised = replaceRefuge(a,b);
  assert.equal(load({...a,refuge:{clearance:0.3,sources:['舊組合']}}),'');
  assert.equal(load(revised),'');
  assert.match(load({...a,refuge:{...a.refuge,boundary:[null]}}),/庇護島/);
  for (const item of [{points:[]},{cpLeft:[points[0]]},{refuge:{...b.refuge,excludedKeys:[5]}},
    {refuge:{...b.refuge,boundary:[...points,{x:2,y:NaN}]}}]) {
    assert.match(load({...revised,previousRefuge:{...b,...item}}),/前版/);
  }
});
