import { test, expect } from './cad';

// Firefox 支援觸控及窄視窗，但不支援 Playwright 的 isMobile 選項。
test.use({ viewport: { width: 390, height: 780 }, hasTouch: true,
  isMobile: async ({ browserName }, use) => use(browserName !== 'firefox') });

test('窄畫布保留全寬，側邊面板能選取整層，轉成橫向會收合功能區', async ({ page, cad }) => {
  const canvas = page.locator('canvas').first();
  await expect(canvas).toHaveCSS('width', '390px');
  await page.getByText('＋ 設計十字路口', { exact: true }).tap();
  await cad.button('建立路口').tap();
  await page.locator('#toggle-side-panel').tap();
  await page.locator('#layer-select-road_arrow').tap();
  await expect(page.locator('#right-property-panel')).toContainText('8 個物件');
  await cad.button('關閉側邊面板').tap();
  await expect(canvas).toHaveCSS('width', '390px');
  const before = (await canvas.boundingBox())!;
  await cad.button('收合功能區').tap();
  await expect(page.locator('#ribbon')).toHaveCount(0);
  expect((await canvas.boundingBox())!.height).toBeGreaterThan(before.height + 100);
  await page.locator('#ribbon-tab-draw').tap();
  await expect(page.locator('#ribbon')).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('#ribbon')).toHaveCount(0);
  await expect(canvas).toHaveCSS('width', '844px');
  expect((await canvas.boundingBox())!.height).toBeGreaterThan(270);
  await page.locator('#toggle-side-panel').tap();
  await expect(page.locator('#right-property-panel')).toContainText('8 個物件');
  await page.keyboard.press('Escape');
  await expect(page.locator('#mobile-panel')).toHaveCount(0);
  await page.locator('#mode-simulation').tap();
  await cad.button('略過').tap();
  await page.locator('#ribbon-tab-draw').tap();
  await cad.button('① 選車種').tap();
  await expect(page.getByRole('dialog', { name: '軌跡模擬' })).toBeVisible();
});

test('畫到一半可單指平移與雙指縮放，返回後從原節點繼續繪製', { tag:'@cdp' }, async ({ page, cad }) => {
  await cad.create();
  const original = await cad.elements();
  await page.locator('#tool-btn-white_solid').tap();
  await page.touchscreen.tap(65, 332);
  const finish = page.locator('#btn-complete-smartpath');
  await expect(finish).toBeDisabled();
  await cad.button('平移與縮放').tap();
  const scale = page.locator('#status-bar span[title*="96 dpi"]');
  const initial = await scale.textContent();
  await cad.button('放大畫布').tap();
  await expect(scale).not.toHaveText(initial!);
  await cad.button('縮小畫布').tap();
  await expect(scale).toHaveText(initial!);
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', xs: number[]) => {
    // 模擬移動後停穩再放開。零時間的快速滑動會讓 Chromium 吞掉下一次點擊。
    if (type !== 'touchStart') await page.waitForTimeout(120);
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x, i) => ({ x, y: 400, id: i + 1 })) });
  };
  await touch('touchStart', [140, 220]);
  await touch('touchMove', [100, 260]);
  await touch('touchEnd', []);
  await expect(scale).not.toHaveText(initial!);
  const beforePan = await page.locator('canvas').first().screenshot();
  await touch('touchStart', [120]);
  await touch('touchMove', [210]);
  await touch('touchEnd', []);
  await expect.poll(async () => (await page.locator('canvas').first().screenshot()).equals(beforePan)).toBe(false);
  await cdp.detach();
  await cad.button('返回編輯').tap();
  await expect(finish).toBeDisabled();
  expect(await cad.elements()).toEqual(original);
  await page.touchscreen.tap(250, 500);
  await expect(finish).toBeEnabled();
  await finish.tap();
  const result = await cad.elements();
  expect(result.slice(0, original.length)).toEqual(original);
  expect(result).toHaveLength(original.length + 1);
  expect(result.at(-1)).toMatchObject({ type: 'white_solid', points: [expect.anything(), expect.anything()] });
});

test('320 像素寬仍能顯示選單，縮放全圖可容納兩端各 300 公尺的路段', async ({ page, cad }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.locator('canvas').first()).toHaveCSS('width', '320px');
  expect(await page.locator('#menu-bar').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator('#menu-file-btn').tap();
  await page.locator('#menu-template-btn').tap();
  await cad.field('兩向路段長 (m)').fill('300');
  await cad.button('建立路口').tap();
  await cad.button('畫布縮放全圖').tap();
  const scale = page.locator('#status-bar span[title*="96 dpi"]');
  await expect.poll(async () => Number((await scale.textContent())?.split(':')[1])).toBeGreaterThan(8000);
});
