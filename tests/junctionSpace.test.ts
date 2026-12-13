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

import {revisionPreview,revisionPatch,revisionCsv} from '../src/junctionRevision';
import {createJunctionSolver} from '../src/junctionSpace';

test('分區順序改變時以輪廓配對，保留識別碼、前版、用途及目前試放限制',()=>{
  const input=sample(box(4,-2,2,15));
  const first=junctionSpace(input);
  const [old]=addLots(input,first,[1],()=> 'same-id');
  const original=JSON.stringify(old);
  input.data.elements=[old];
  input.settings.built=[old.id];
  input.settings.radius=0.35;
  const next=junctionSpace(input);
  next.lots.reverse();
  next.lots.forEach((l,i)=>l.index=i+1);
  const choices={[first.lots[1].key]:4};
  const preview=revisionPreview(input,next,choices);
  assert.ok(preview.ready);
  assert.equal(preview.rows[0].lot?.index,2);
  assert.ok(preview.after>preview.before);
  assert.equal(preview.lost,0);
  assert.deepEqual(preview.choices,choices);
  const [moved]=revisionPatch(input,preview);
  assert.equal(JSON.stringify(old),original);
  assert.equal(moved.id,old.id);
  assert.equal(moved.previousRefuge?.refuge.radius,0.65);
  assert.equal(moved.refuge?.radius,0.35);
  assert.ok(revisionCsv(input,preview).includes('same-id'));
  assert.equal(revisionPreview(input,next,choices,4.5).ready,false);
  input.data.unavailable=['車流不足'];
  assert.deepEqual(revisionPatch(input,preview),[]);
  input.data.unavailable=[];
  input.data.elements=[moved];
  const history=revisionPreview(input,junctionSpace(input),choices);
  assert.ok(history.history);
  assert.equal(history.after,preview.after);
  assert.equal(history.before,preview.before);
  assert.deepEqual(revisionPatch(input,history),[]);
  assert.equal(projectError({cad:{elements:[moved],streetBrief:{space:input.settings}}}),'');
});

test('車流切開舊島或兩舊島合併，阻擋整批覆寫。舊註記另列原始座標',()=>{
  const first=sample(box(1,-2,1,15));
  const r=junctionSpace(first);
  const [old]=addLots(first,r,[1],()=> 'left');
  const cut=sample(box(5,-2,1,15));
  cut.data.elements=[old];
  cut.settings.built=[old.id];
  const init=revisionPreview(cut,junctionSpace(cut),{[r.lots[1].key]:2});
  assert.match(init.rows[0].reason!,/跨越多個/);
  assert.equal(init.lost,1);
  assert.ok(revisionCsv(cut,init).includes('未沿用註記'));
  assert.ok(revisionCsv(cut,init).includes('銜接人行道'));
  assert.deepEqual(revisionPatch(cut,init),[]);
  const split=sample(box(5,-2,1,15));
  let count=0;
  const both=addLots(split,junctionSpace(split),[1,2],()=>String(++count));
  const merged=sample(box(0,0,10,1));
  merged.data.elements=both;
  merged.settings.built=both.map(e=>e.id);
  const info=revisionPreview(merged,junctionSpace(merged),{});
  assert.ok(info.rows.every(r=>r.reason?.includes('合併')));
  assert.equal(info.ready,false);
});

test('位移過大、手動控制點或原島失去餘地時保留現況',()=>{
  const input=sample(box(4,-2,2,15));
  const [old]=addLots(input,junctionSpace(input),[1],()=> 'old');
  input.settings.built=[old.id];
  input.data.elements=[old];
  input.settings.radius=0.35;
  const cp={...old,cpLeft:old.points,cpRight:old.points};
  input.data.elements=[cp];
  assert.match(revisionPreview(input,junctionSpace(input),{}).rows[0].reason!,/手調/);
  input.data.elements=[{...old,points:old.points.map(p=>({...p,y:p.y+6}))}];
  assert.match(revisionPreview(input,junctionSpace(input),{}).rows[0].reason!,/交集/);
  input.data.elements=[{...old,points:old.points.map(p=>({...p,y:p.y+16}))}];
  assert.match(revisionPreview(input,junctionSpace(input),{}).rows[0].reason!,/無對應/);
});

test('快取的車流分區在改變淨距和邊界後與完整重算逐點相同',()=>{
  const input=sample(box(4,-2,2,15));
  const solve=createJunctionSolver(input.data);
  for(const [radius,gap,w] of [[0.65,0,10],[0.45,0,10],[0.45,0.3,10],[0.45,0.3,11],[0.65,0,10]]){
    const settings={...input.settings,boundary:box(0,0,w,10),gap,radius};
    assert.deepEqual(solve(settings),junctionSpace({...input,settings}));
  }
});
