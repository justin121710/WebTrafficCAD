import {test} from 'node:test';
import assert from 'node:assert/strict';
import {junctionSpace,account,addLots,regionSum,spaceCsv,type SpaceInput} from '../src/junctionSpace';
import {bboxOf} from '../src/simulation/geom';
import {projectError} from '../src/projectCheck';
import type {Point2D} from '../src/types';

const box=(x:number,y:number,w:number,h:number)=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
const sample=(...shapes:Point2D[][]):SpaceInput=>({
  settings:{gap:0,radius:0.65,boundary:box(0,0,10,10),built:[]},
  data:{elements:[],floor:0,islandIsHard:true,unavailable:[],paths:shapes.map((pts,i)=>({
    key:i+'|p',pathId:String(i),name:'流向'+i,vehicle:'車',vehicleId:'p',guide:[],
    hulls:[{pts,bbox:bboxOf(pts),pose:0,s:0,comp:'mirror'}],
  }))},
});

test('整個路口先扣掃掠聯集。反向重合、多流向交疊與既有鋪面均只計一次',()=>{
  const input=sample(box(3,-2,3,20),box(3,-2,3,20).reverse(),box(-1,4,12,2));
  input.data.elements.push({type:'Sidewalk',id:'a',points:box(0,0,5,5)});
  const r=junctionSpace(input);
  assert.equal(regionSum(r.swept),44);
  assert.equal(regionSum(r.unswept),56);
  assert.equal(r.raw,56);
  assert.equal(regionSum(r.reserved),12);
  assert.equal(r.free,44);
  assert.equal(r.difference,0);
  assert.equal(r.lots.length,3);
  assert.ok(r.lots.every(l=>l.touches));
  const choices={[r.lots[2].key]:3};
  const a=account(r,[1],choices);
  assert.equal(a.review,12);
  assert.equal(a.unassigned,16);
  assert.equal(a.islands+a.gap,16);
  assert.match(spaceCsv(input,r,[1],choices),/未掃掠區 4 外環/);
});

test('孔洞不會被封成島體，完整保留原始分區與孔洞座標',()=>{
  const input=sample(box(2,2,6,6));
  const r=junctionSpace(input);
  assert.equal(r.lots[0].area,64);
  assert.equal(r.lots[0].region.length,2);
  assert.equal(addLots(input,r,[1],()=> 'a').length,0);
  assert.match(spaceCsv(input,r,[],{}),/孔洞 1/);
  input.settings.gap=0.3;
  const next=junctionSpace(input);
  assert.equal(next.raw,64);
  assert.ok(next.free<64);
  assert.ok(Math.abs(next.free+regionSum(next.buffer)-64)<0.0001);
});

test('無預設島即可建立內部曲線島。存檔可重現，變動及漏算保留原圖阻擋疊建',()=>{
  const input=sample(box(1,0,1,10),box(8,0,1,10),box(0,1,10,1),box(0,8,10,1));
  const r=junctionSpace(input);
  assert.equal(r.lots.length,9);
  assert.equal(r.lots.filter(l=>!l.touches).length,1);
  assert.equal(r.lots[0].area,36);
  const [item]=addLots(input,r,[1],()=> 'curve');
  assert.ok(item.points.length>40);
  input.settings.built=[item.id];
  input.data.elements=[item];
  const cad={elements:[item],streetBrief:{space:input.settings}};
  assert.equal(projectError({cad}),'');
  const same=junctionSpace(JSON.parse(JSON.stringify(input)));
  assert.equal(same.lots[0].placed,'curve');
  assert.deepEqual(addLots(input,same,[1],()=> 'xx'),[]);
  input.data.unavailable=['左轉'];
  assert.deepEqual(addLots(input,same,[2],()=> 'xx'),[]);
  input.data.unavailable=[];
  input.settings.radius=0.5;
  const stale=junctionSpace(input);
  assert.deepEqual(stale.stale,['curve']);
  assert.deepEqual(addLots(input,stale,[1,2],()=> 'xx'),[]);
  input.settings.built=[];
  const fixed=junctionSpace(input);
  assert.ok(regionSum(fixed.existing)>35);
  input.settings.radius=0;
  assert.notEqual(projectError({cad}),'');
  assert.throws(()=>junctionSpace(input),/淨距/);
});
