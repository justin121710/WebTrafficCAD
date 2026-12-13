import { test, expect } from './cad';

test('三心曲線可由圖面取三點、匯出計算表、修改參數、復原與重載', async ({ cad, page }) => {
  await cad.button('三心曲線').click();
  await expect(cad.dialog).toContainText('弧長 26.180 m');
  await cad.field('轉向角 Δ (°)').fill('30');
  await expect(cad.button('加入圖面')).toBeDisabled();
  await cad.button('從圖面取三點').click();
  const canvas = page.locator('canvas').first();
  for (const [x,y] of [[130,280],[340,280],[340,95]]) await canvas.click({ position: {x,y} });
  await expect(cad.dialog).toContainText('左轉 90°');
  await cad.field('入口半徑 R1').fill('32');
  const csv = await cad.download(cad.button('計算表 CSV'));
  expect(csv).toContain('R1,32,15');
  expect(csv).toContain('C23,');
  await cad.button('加入圖面').click();
  const [curve] = await cad.elements();
  expect(curve).toMatchObject({ type:'three_center_curve', R1:32, R2:10, R3:30 });
  await page.locator('#edit-corner').click();
  await cad.field('主弧半徑 R2').fill('12');
  await cad.button('依 R2 套用 3 ∶ 1 ∶ 3').click();
  await cad.button('更新曲線').click();
  const changed = await cad.project();
  expect(changed.cad.elements).toMatchObject([{ id:curve.id, R1:36, R2:12, R3:36 }]);
  await page.keyboard.press('Control+z');
  expect(await cad.elements()).toEqual([curve]);
  await cad.load(changed);
  await page.locator('#layer-select-curve').click();
  await page.locator('#edit-corner').click();
  await expect(cad.field('主弧半徑 R2')).toHaveValue('12');
  await page.keyboard.press('Escape');
  await page.locator('#ribbon-tab-output').click();
  const dxf = await cad.download(page.locator('#export-dxf-btn'));
  expect(dxf.split('\r\nARC\r\n')).toHaveLength(4);
});

test('四角套用非對稱三心曲線，攔截路段不足，方案儲存後可以重建', async ({ cad, page }) => {
  await page.locator('#design-intersection').click();
  await cad.field('四角套用三心曲線').check();
  await cad.field('出口半徑 R3').fill('130');
  await expect(cad.dialog).toContainText('轉角與標線空間不足');
  await expect(cad.button('建立路口')).toBeDisabled();
  await cad.field('出口半徑 R3').fill('36');
  await cad.button('另存方案').click();
  await cad.field('方案名稱').fill('路緣');
  await cad.button('儲存方案').click();
  await cad.button('取消').click();
  const project = await cad.project();
  await cad.load(project);
  await cad.designer();
  await cad.field('專案方案').selectOption({ label: '路緣' });
  await cad.button('載入方案').click();
  await expect(cad.field('出口半徑 R3')).toHaveValue('36');
  await cad.button('建立路口').click();
  const curves = (await cad.elements()).filter(e => e.type === 'three_center_curve');
  expect(curves).toHaveLength(4);
  expect(curves.every(c => c.R3 === 36)).toBe(true);
});

function path(name: string, points: number[][]) {
  return { id:name, name, vehicleIds:['aashto-p'], source:{ kind:'polyline', nodes:points.map(([x,y]) => ({p:{x,y},R:12})) } };
}
test('真實軌跡扣除掃掠、重算淨距、選擇內側候選區、下載重載及整組復原', async ({ cad, page }) => {
  await page.locator('#design-refuge').click();
  await expect(cad.button('在圖面圈選範圍')).toBeDisabled();
  await cad.button('取消').click();
  const paths = [path('向東',[[-30,-6],[30,-6]]),path('向北',[[-7,-30],[-7,30]]),path('右轉',[[-30,5],[7,5],[7,-30]])];
  await cad.load({ cad:{elements:[]}, simulation:{ version:2, paths } });
  await page.locator('#design-refuge').click();
  await expect(cad.dialog.getByRole('checkbox')).toHaveCount(3);
  await cad.button('在圖面圈選範圍').click();
  const canvas = page.locator('canvas').first();
  const rect = (await canvas.boundingBox())!;
  for (const [x,y] of [[-11,-10],[11,-10],[11,10],[-11,10]]) {
    await canvas.click({ position: { x: rect.width/2 + x*12, y: rect.height/2 - y*12 } });
  }
  await cad.button('完成圈選').click();
  const inner = cad.dialog.getByRole('button', { name: /^候選 2\s/ });
  await expect(inner).toContainText('63.176 m²');
  await expect(cad.button('建立庇護島')).toBeDisabled();
  await inner.click();
  await cad.field('掃掠外加淨距 (m)').fill('0.6');
  await expect(cad.button('建立庇護島')).toBeDisabled();
  await expect(inner).not.toContainText('63.176 m²');
  await cad.field('掃掠外加淨距 (m)').fill('0.3');
  await expect(inner).toContainText('63.176 m²');
  await inner.click();
  await cad.button('建立庇護島').click();
  await expect(page.locator('#right-property-panel')).toContainText('63.176 m²');
  const project = await cad.project();
  expect(project.cad.elements).toMatchObject([{ type:'island', refuge: { clearance:0.3 } }]);
  expect(project.cad.elements[0].refuge.sources).toHaveLength(3);
  await page.keyboard.press('Control+z');
  expect(await cad.elements()).toHaveLength(0);
  await cad.load(project);
  await page.locator('#layer-select-refuge').click();
  await expect(page.locator('#right-property-panel')).toContainText('PAVE-REFUGE');
  await page.locator('#ribbon-tab-output').click();
  expect(await cad.download(page.locator('#export-dxf-btn'))).toContain('PAVE-REFUGE');
});

test('手機可開啟兩個設計器，無水平溢位', async ({ page, cad }) => {
  await page.setViewportSize({ width:320, height:640 });
  for (const id of ['#design-corner','#design-refuge','#design-intersection']) {
    await page.locator(id).click();
    if (id === '#design-intersection') await cad.field('四角套用三心曲線').check();
    expect(await cad.dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await cad.button('取消').click();
  }
});

test('首頁範例可加入圓角庇護島，移動後自動發現軌跡侵入', async ({ cad, page }) => {
  await page.getByText('用車輛軌跡找出庇護島').click();
  await cad.field('島頭圓角上限 (m)').fill('0.75');
  await cad.dialog.getByRole('button', { name: /軌跡圍合/ }).click();
  await cad.button('建立庇護島').click();
  const checks = page.locator('#refuge-checks');
  await expect(checks.locator('.refuge-result')).toHaveCount(3);
  await expect(checks).not.toContainText('侵入');
  await cad.transform();
  await cad.field('X 位移 (m)').fill('-3');
  await cad.button('套用變換').click();
  await expect(checks).toContainText('侵入或接觸');
  await page.keyboard.press('Control+z');
  await page.locator('#layer-select-refuge').click();
  await expect(checks.locator('.refuge-result')).toHaveCount(3);
  await expect(checks).not.toContainText('侵入');
});

test('受損檔案保留現有圖面，載入其他專案前可取消以保護未儲存變更', async ({ cad, page }) => {
  await cad.create();
  const load = (elements: unknown[]) => page.locator('input[accept=".json"]').setInputFiles({
    name:'project.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify({cad:{elements}})),
  });
  await load([{type:'three_center_curve',id:'bad',points:[]}]);
  await expect(page.locator('#app-toast')).toContainText('已保留目前圖面');
  await load([]);
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await cad.button('取消').click();
  expect(await cad.elements()).toHaveLength(41);
});

test('庇護島檢核表依現況出圖，明列已刪除與隱藏的組合，圖名僅作純文字', async ({ cad, page, context }) => {
  await page.getByText('用車輛軌跡找出庇護島').click();
  await cad.dialog.getByRole('button', {name:/軌跡圍合/}).click();
  await cad.button('建立庇護島').click();
  const project = await cad.project();
  const report = page.locator('#refuge-report');
  const full = await cad.download(report);
  expect(full).toContain('63.176 m²');
  expect(full).toContain('3 組');
  expect(full).not.toContain('未能核對的原始組合');
  project.simulation.paths[0].visible = false;
  project.simulation.paths.splice(1,1);
  project.projectName = '練習 <script>123</script>';
  await cad.load(project);
  await page.locator('#layer-select-refuge').click();
  const checks = page.locator('#refuge-checks');
  await expect(checks).toContainText('未能核對的原始組合');
  await expect(checks.locator('.refuge-result')).toHaveCount(1);
  const html = await cad.download(report);
  const viewer = await context.newPage();
  await viewer.setContent(html);
  await expect(viewer.locator('script')).toHaveCount(0);
  await expect(viewer.locator('body')).toContainText(project.projectName);
  await expect(viewer.locator('tbody tr')).toHaveCount(1);
  await expect(viewer.locator('svg path').first()).toBeVisible();
  const warn = viewer.locator('p.warn').filter({hasText:'未能核對'});
  await expect(warn).toContainText('東向直行');
  await expect(warn).toContainText('北向直行');
});
