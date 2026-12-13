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
    p.setDefaultTimeout(20000);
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
  for(const project of ['street-walk','dutch-junction','intersection-corners','refuge']) {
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
    if(project==='street-walk'){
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
        assert.ok(dxf.includes('PAVE-BICYCLE') && dxf.includes('REF-BUILDING-LINE'));
      } else assert.equal(dxf.toString().split('\r\nARC\r\n').length,13);
    }
    await p.close();
    console.log('已驗證',project);
  }
  const {combinedExample}=await tsImport('./combined-example.ts',import.meta.url);
  const demo=combinedExample(JSON.parse(files['examples/dutch-junction.json'].toString()));
  files['examples/dutch-before.json']=Buffer.from(demo.before);
  files['examples/dutch-after.json']=Buffer.from(demo.after);
  const exercise=await page();
  await exercise.setContent(app.toString());
  await exercise.locator('input[accept=".json"]').setInputFiles({
    name:'dutch-before.json',mimeType:'application/json',buffer:files['examples/dutch-before.json'],
  });
  await exercise.locator('#app-toast').filter({hasText:/已開啟專案/}).waitFor();
  await exercise.locator('#design-audit').click();
  await exercise.locator('#audit-detail').waitFor();
  const exportReview=async name=>{
    const wait=exercise.waitForEvent('download');
    await exercise.getByRole('button',{name,exact:true}).click();
    return readFile(await (await wait).path());
  };
  files['examples/dutch-clearance.csv']=await exportReview('明細 CSV');
  const body=await exportReview('可列印報表');
  assert.ok(body.toString().includes('8 處待處理'));
  files['examples/dutch-clearance.pdf']=await pdf(body.toString());
  await exercise.close();
  console.log('已驗證八條教學軌跡、八座島體及調整後的實體淨距');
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
