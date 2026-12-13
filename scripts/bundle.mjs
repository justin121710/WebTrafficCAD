// 測試及展示使用相同的離線成品。範例與圖說由實際介面匯出。
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {zipSync,unzipSync} from 'fflate';
import {tsImport} from 'tsx/esm/api';

const {version}=JSON.parse(await readFile('package.json','utf8'));
const app=await readFile('dist/WebTrafficCAD.html');
const files={
  'WebTrafficCAD.html':app,
  'THIRD-PARTY-NOTICES.txt':await readFile('dist/THIRD-PARTY-NOTICES.txt'),
  '快速開始.txt':Buffer.from('\ufeff'+(await readFile('docs/quick-start.txt','utf8')).replace(/\r?\n/g,'\r\n')),
};
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const faults=[];
const shots={};
try {
  const page=async()=>{
    const p=await b.newPage({offline:true,viewport:{width:1480,height:1020},acceptDownloads:true});
    p.setDefaultTimeout(75000);
    p.on('pageerror',e=>faults.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url())) faults.push(r.url());});
    return p;
  };
  const pdf=async html=>{
    const p=await page();
    await p.setContent(html);
    await p.evaluate(()=>document.fonts.ready);
    const data=await p.pdf({format:'A4',preferCSSPageSize:true,printBackground:true});
    await p.close();
    return data;
  };
  for(const project of ['whole','street-walk','dutch-junction','intersection-corners','refuge']) {
    const p=await page();
    await p.setContent(app.toString());
    const button=name=>p.getByRole('button',{name,exact:typeof name==='string'});
    const dl=async locator=>{
      const wait=p.waitForEvent('download');
      await locator.click();
      return readFile(await (await wait).path());
    };
    const save=async name=>{
      await p.locator('#menu-file-btn').click();
      const data=await dl(p.locator('#save-project-btn'));
      files['examples/'+name+'.json']=data;
      return JSON.parse(data).cad.elements;
    };
    const capture=async key=>{
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      shots[key]=await p.locator('dialog[open] canvas').evaluate(c=>c.toDataURL());
    };
    await p.locator('#start-drawing').waitFor();
    if(project==='whole'){
      await p.locator('#space-sample').click();
      await p.locator('#space-counts').filter({hasText:'1074.50'}).waitFor();
      await button('① 未掃掠區').click();
      await capture('rawSpace');
      await button('取消').click();
      assert.equal((await save('whole-before')).filter(e=>e.refuge).length,0);
      await p.locator('#design-space').click();
      await button('勾選內部 8 區').click();
      assert.ok((await p.locator('#space-balance').innerText()).includes('170.58'));
      await capture('wholeSpace');
      await button('③ 曲線島緣').click();
      await capture('wholeDetail');
      await button('建立曲線島（8）').click();
      await button('確認建立').click();
      const items=await save('whole-after');
      assert.equal(items.filter(e=>e.refuge?.fromJunction).length,8);
      await p.locator('#ribbon-tab-output').click();
      const dxf=await dl(p.locator('#export-dxf-btn'));
      assert.ok(dxf.includes('PAVE-REFUGE'));
      files['examples/whole-after.dxf']=dxf;
      await p.close();
      const replay=await page();
      await replay.setContent(app.toString());
      await replay.locator('input[accept=".json"]').setInputFiles({
        name:'whole-after.json',mimeType:'application/json',buffer:files['examples/whole-after.json'],
      });
      await replay.locator('#app-toast').filter({hasText:/已開啟專案/}).waitFor();
      await replay.locator('#design-space').click();
      await replay.locator('#space-replay').filter({hasText:'8 座已建島逐點核對完成'}).waitFor();
      const wait=replay.waitForEvent('download');
      await replay.getByRole('button',{name:'分區與座標 CSV'}).click();
      const csv=await readFile(await (await wait).path());
      assert.equal(csv.toString().match(/,已建重現,/g)?.length,8);
      files['examples/whole-areas.csv']=csv;
      await replay.getByRole('button',{name:'待檢討 42',exact:true}).click();
      for (let i=9;i<=50;i++) {
        const detail=replay.locator('#space-detail');
        await detail.filter({hasText:'區域 '+String(i).padStart(2,'0')}).waitFor();
        // 僅教學個案的討論意向。不得推論為同面積、同序號分區的一般處方。
        const intention=i<=12 || (i>=21&&i<=32)?2:i>=13&&i<=14?3:1;
        await detail.getByLabel('區域處理方式').selectOption(String(intention));
      }
      await replay.getByRole('button',{name:'待檢討 0',exact:true}).waitFor();
      assert.ok((await replay.locator('#space-balance').innerText()).includes('未分配 0.00'));
      await replay.getByRole('button',{name:'全部 50',exact:true}).click();
      const saveFile=async locator=>{
        const wait=replay.waitForEvent('download');
        await locator.click();
        return readFile(await (await wait).path());
      };
      files['examples/whole-reviewed.csv']=await saveFile(replay.getByRole('button',{name:'分區與座標 CSV'}));
      await replay.getByRole('button',{name:'儲存範圍與註記'}).click();
      await replay.locator('#menu-file-btn').click();
      const reviewed=await saveFile(replay.locator('#save-project-btn'));
      assert.equal(Object.keys(JSON.parse(reviewed).cad.streetBrief.space.choices).length,42);
      files['examples/whole-reviewed.json']=reviewed;
      const action=name=>replay.getByRole('button',{name,exact:true});
      const drawing=async (name,selector)=>{
        await replay.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        shots[name]='data:image/png;base64,'+(await replay.locator(selector).screenshot()).toString('base64');
      };
      const revision=async (key,count)=>{
        await replay.locator('#compare-changes').click();
        await replay.locator('#change-panel').waitFor();
        await action('放大島緣').click();
        await drawing(key,'#change-map');
        files['examples/'+key+'.csv']=await saveFile(action('更新對照 CSV'));
        await action('更新曲線島（'+count+'）').click();
        await action('確認更新島體').click();
        await replay.locator('#menu-file-btn').click();
        const updated=await saveFile(replay.locator('#save-project-btn'));
        files['examples/'+key+'.json']=updated;
        const after=JSON.parse(updated),before=JSON.parse(reviewed);
        const edits=after.cad.elements.filter(el=>el.previousRefuge);
        assert.equal(edits.length,count);
        for(const el of edits)
          assert.deepEqual(el.previousRefuge.points,before.cad.elements.find(e=>e.id===el.id).points);
        assert.deepEqual(after.cad.streetBrief.space.built,before.cad.streetBrief.space.built);
        await replay.locator('#ribbon-tab-output').click();
        files['examples/'+key+'.dxf']=await saveFile(replay.locator('#export-dxf-btn'));
        await replay.locator('#ribbon-tab-draw').click();
        return after;
      };
      await replay.locator('#design-space').click();
      await replay.locator('#space-replay').waitFor();
      await replay.getByLabel('修圓上限 (m)').fill('0.45');
      await action('重新計算').click();
      const rounded=await revision('whole-radius',8);
      assert.equal(Object.keys(rounded.cad.streetBrief.space.choices).length,42);
      await replay.keyboard.press('Control+z');
      await replay.locator('#menu-file-btn').click();
      const undo=JSON.parse(await saveFile(replay.locator('#save-project-btn')));
      assert.deepEqual(undo.cad.elements,JSON.parse(reviewed).cad.elements);
      assert.deepEqual(undo.cad.streetBrief,JSON.parse(reviewed).cad.streetBrief);
      await replay.locator('#mode-simulation').click();
      await replay.locator('#sim-tab-path').click();
      await replay.getByText('東側右轉',{exact:true}).first().click();
      const radius=replay.locator('tbody tr td:nth-child(4) input.sim-num');
      assert.equal(await radius.inputValue(),'8');
      await radius.fill('9');
      await replay.locator('#mode-cad').click();
      await replay.locator('#design-space').click();
      const turn=await revision('whole-turn',2);
      assert.equal(turn.simulation.paths.find(p=>p.name==='東側右轉').source.nodes[1].R,9);
      await replay.locator('#design-space').click();
      await replay.locator('#space-replay').filter({hasText:'8 座已建島逐點核對完成'}).waitFor();
      await action('與前版比對').click();
      assert.ok((await replay.locator('#change-stats').innerText()).includes('41.243'));
      await replay.close();
      const study=await readFile('docs/whole-study.html','utf8');
      files['Whole-junction-study.pdf']=await pdf(study.replace(/{{([\w-]+)}}/g,(_,key)=>{assert.ok(shots[key]);return shots[key];}));
      console.log('全路口差集已從零座島建立，重開專案後逐點吻合');
      continue;
    } else if(project==='street-walk'){
      await p.getByText('從建築線與車流推算人行道').click();
      await button(/載入街角練習/).click();
      await p.locator('#street-metrics').getByText(/190.73/).waitFor();
      const image=await p.getByRole('img',{name:'建築線延伸與車輛掃掠差集'}).screenshot();
      shots.walk='data:image/png;base64,'+image.toString('base64');
      await button('建立人行道').click();
      const items=await save(project);
      assert.equal(items[1].walkSource.sources.length,3);
    } else if(project==='refuge'){
      await p.getByText('用車輛軌跡找出庇護島').click();
      await button(/軌跡圍合/).click();
      await button('建立庇護島').click();
      files['examples/refuge-report.pdf']=await pdf((await dl(p.locator('#refuge-report'))).toString());
      assert.equal((await save(project))[0].refuge.sourceKeys.length,3);
      await p.locator('#edit-refuge').click();
      await p.getByLabel('掃掠外加淨距 (m)',{exact:true}).fill('0.6');
      await p.getByLabel('島頭圓角上限 (m)',{exact:true}).fill('0.75');
      await button(/軌跡圍合/).click();
      files['examples/refuge-changes.csv']=await dl(button('比較表 CSV'));
      await button('更新庇護島').click();
      assert.ok((await save('refuge-revised'))[0].previousRefuge);
    } else {
      const dutch=project==='dutch-junction';
      await p.locator('#project-name-header').fill(dutch ? '荷式保護路口' : '三心曲線十字路口');
      if(dutch){
        await button('荷式保護路口').click();
        await capture('main');
        await button('完整路段').click();
        await capture('full');
        await button('緊湊路口').click();
        await button('路口細部').click();
        await capture('compact');
        await button('主次道路').click();
        await button('建立荷式路口').click();
      } else {
        await p.locator('#design-intersection').click();
        await p.getByLabel('四角套用三心曲線').check();
        await button('建立路口').click();
      }
      const items=await save(project);
      await p.locator('#ribbon-tab-output').click();
      const dxf=await dl(p.locator('#export-dxf-btn'));
      files['examples/'+project+'.dxf']=dxf;
      if(dutch){
        assert.equal(items.filter(e=>e.arrowType==='left').length,2);
        assert.ok(dxf.includes('PAVE-BICYCLE') && dxf.includes('REF-BUILDING-LINE') && dxf.includes('PAVE-MEDIAN-WAIT'));
      } else assert.equal(dxf.toString().split('\r\nARC\r\n').length,13);
    }
    await p.close();
    console.log('已驗證',project);
  }
  const {combinedExample}=await tsImport('./combined-example.ts',import.meta.url);
  for (const alternate of [false,true]) {
    const demo=combinedExample(JSON.parse(files['examples/dutch-junction.json'].toString()),alternate);
    const prefix=alternate?'dutch-setback':'dutch';
    const review=alternate?'dutch-setback':'dutch-clearance';
    files['examples/'+prefix+'-before.json']=Buffer.from(demo.before);
    files['examples/'+prefix+'-after.json']=Buffer.from(demo.after);
    const exercise=await page();
    await exercise.setContent(app.toString());
    await exercise.locator('input[accept=".json"]').setInputFiles({
      name:prefix+'-before.json',mimeType:'application/json',buffer:Buffer.from(demo.before),
    });
    await exercise.locator('#app-toast').filter({hasText:/已開啟專案/}).waitFor();
    await exercise.locator('#design-audit').click();
    await exercise.locator('#audit-detail').waitFor();
    const button=name=>exercise.getByRole('button',{name,exact:true});
    const exportReview=async name=>{
      const wait=exercise.waitForEvent('download');
      await button(name).click();
      return readFile(await (await wait).path());
    };
    await exercise.locator('#waiting-tab').click();
    if (!alternate) {
      await button('設定試放條件').click();
      await button('套用試放條件').click();
    }
    await exercise.locator('#audit-list button').filter({hasText:/^10中央島頭/}).click();
    const info=await exercise.locator('#waiting-detail').innerText();
    assert.ok(info.includes(alternate?'2.442 m':'2.301 m'),info);
    await exercise.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    shots[alternate?'longTurn':'shortTurn']=await exercise.locator('#audit-map canvas').evaluate(c=>c.toDataURL());
    files['examples/'+review+'.csv']=await exportReview('明細 CSV');
    const body=await exportReview('可列印報表');
    assert.ok(body.toString().includes(alternate?'6 處待處理':'8 處待處理'));
    assert.ok(body.toString().includes(alternate?'0 處暫停批次裁切':'4 處暫停批次裁切'));
    files['examples/'+review+'.pdf']=await pdf(body.toString());
    await exercise.close();
    console.log('已複核建築線、車流、中央等候區與島體試放',prefix);
  }
  const comparison=await readFile('docs/waiting-study.html','utf8');
  files['Waiting-space-study.pdf']=await pdf(comparison.replace(/{{(\w+)}}/g,(_,key)=>{assert.ok(shots[key]);return shots[key];}));
  const template=await readFile('docs/street-study.html','utf8');
  const html=template.replace(/{{(\w+)}}/g,(_,key)=>{assert.ok(shots[key]);return shots[key];});
  files['Street-design-study.pdf']=await pdf(html);
  assert.deepEqual(faults,[]);
}finally{await b.close();}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
files['SHA256SUMS.txt']=Buffer.from(Object.entries(files).map(([name,bytes])=>hash(bytes)+'  '+name+'\n').join(''));
const archive=zipSync(files,{level:9});
const restored=unzipSync(archive);
for(const [name,bytes] of Object.entries(files)) assert.equal(hash(restored[name]),hash(bytes));
const name='dist/WebTrafficCAD-'+version+'.zip';
await writeFile(name,archive);
console.log(name,hash(archive));
