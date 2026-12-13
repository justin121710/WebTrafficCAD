import {test,expect} from './cad';

test('全路口從零座預設島扣掉 12 組車流，逐區判讀、建島、存檔及重開重算',async({page,cad})=>{
  test.setTimeout(155000);
  await page.locator('#space-sample').click();
  await expect(cad.dialog).toContainText('12 組車流');
  const counts=page.locator('#space-counts');
  await expect(counts).toContainText('1074.50',{timeout:55000});
  for (const n of ['1582.15','507.65','94.22','365.95']) await expect(counts).toContainText(n);
  await cad.button('① 未掃掠區').click();
  await expect(page.locator('#space-map')).toContainText('全部未掃掠區');
  await cad.button('② 用地分區').click();
  await cad.button('檢視區域 01').click();
  await expect(page.locator('#space-detail')).toContainText('28.427');
  await cad.field('快選試放直徑 (m)').fill('3');
  await expect(cad.button('勾選內部 4 區')).toBeEnabled();
  await cad.field('快選試放直徑 (m)').fill('2.4');
  await cad.button('勾選內部 8 區').click();
  await expect(page.locator('#space-balance')).toContainText('170.58');
  await cad.button('接邊 30').click();
  await cad.field('區域處理方式').selectOption('2');
  const csv=await cad.download(cad.button('分區與座標 CSV'));
  expect(csv.match(/,勾選試算,/g)).toHaveLength(8);
  expect(csv).toContain('銜接人行道');
  expect(csv).toContain('未掃掠區 1 外環');
  await cad.button('建立曲線島（8）').click();
  await cad.button('確認建立').click();
  const json=await cad.project();
  expect(json.cad.streetBrief.space.built).toHaveLength(8);
  const islands=json.cad.elements.filter((e:any)=>e.refuge);
  expect(islands).toHaveLength(8);
  expect(islands.every((e:any)=>e.refuge.fromJunction && e.points.length>40 && e.refuge.sourceKeys.length===12)).toBe(true);
  await cad.load(json);
  await page.locator('#design-space').click();
  await expect(page.locator('#space-replay')).toContainText('8 座已建島逐點核對完成',{timeout:55000});
  await cad.button('接邊 30').click();
  await expect(cad.field('區域處理方式')).toHaveValue('2');
  await expect(cad.button('待檢討 41')).toBeVisible();
});

test('空白圖面引導先建立車流，無車流不可直接建島',async({page,cad})=>{
  await cad.button('空白繪圖').click();
  await page.locator('#design-space').click();
  await expect(cad.dialog).toContainText('目前沒有完整軌跡');
  await expect(cad.button('圈選整個路口')).toBeDisabled();
  await cad.button('檢查車流').click();
  await expect(page.locator('#sim-audit')).toBeVisible();
});

test('自行圈選整個路口後能由 Enter 送出，註記和邊界在重開後仍可用',async({page,cad})=>{
  test.setTimeout(70000);
  const path=(id:string,x1:number,y1:number,x2:number,y2:number)=>({
    id,name:id,vehicleIds:['aashto-p'],source:{kind:'polyline',nodes:[{p:{x:x1,y:y1},R:8},{p:{x:x2,y:y2},R:8}]}});
  const paths=[path('東向',-30,0,30,0),path('北向',0,-30,0,30)];
  await cad.load({cad:{elements:[]},simulation:{version:2,paths}});
  await page.locator('#design-space').click();
  await cad.button('圈選整個路口').click();
  const canvas=page.locator('canvas').first();
  const {width,height}=(await canvas.boundingBox())!;
  for (const [x,y] of [[-110,-110],[110,-110],[110,110],[-110,110]])
    await canvas.click({position:{x:width/2+x,y:height/2+y}});
  await page.keyboard.press('Enter');
  await expect(cad.button('接邊 4')).toBeVisible({timeout:20000});
  await cad.field('區域處理方式').selectOption('4');
  await cad.field('快選試放直徑 (m)').fill('1.8');
  await cad.button('儲存範圍與註記').click();
  const project=await cad.project();
  expect(project.cad.streetBrief.space.boundary).toHaveLength(4);
  expect(project.cad.elements).toHaveLength(0);
  await cad.load(project);
  await page.locator('#design-space').click();
  await expect(cad.button('待檢討 3')).toBeVisible({timeout:20000});
  await expect(cad.field('快選試放直徑 (m)')).toHaveValue('1.8');
  await expect(cad.field('區域處理方式')).toHaveValue('4');
});
