import { test, expect } from './cad';

test('空畫布的具名方案能自動還原、匯出、重新載入並刪除', async ({ cad, page }) => {
  await cad.designer();
  const lanes = cad.field('兩向單向車道數');
  await lanes.fill('3');
  await cad.button('另存方案').click();
  await cad.field('方案名稱').fill('主幹道');
  await cad.button('儲存方案').click();
  await cad.button('另存方案').click();
  await cad.field('方案名稱').fill(' 主幹道 ');
  await expect(cad.button('儲存方案')).toBeDisabled();
  await cad.button('返回').click();
  await cad.button('取消').click();
  await expect(cad.status).toContainText('已自動暫存');
  await page.reload();
  await page.locator('#autosave-restore-btn').click();
  const saved = await cad.project();
  expect(saved.cad.elements).toHaveLength(0);
  expect(saved.cad.intersectionPresets[0].name).toBe('主幹道');
  await cad.load({ cad: { elements: [] } });
  await cad.designer();
  const choices = cad.field('專案方案');
  await expect(choices).toHaveCount(0);
  await cad.button('取消').click();
  await cad.load(saved);
  await cad.designer();
  await choices.selectOption({ label: '主幹道' });
  await cad.button('載入方案').click();
  await expect(lanes).toHaveValue('3');
  await cad.button('刪除方案').click();
  await cad.button('確認刪除').click();
  await expect(choices).toHaveCount(0);
  await cad.button('建立路口').click();
  expect(await cad.elements()).toHaveLength(53);
});

test('IndexedDB 寫入失敗時保留最新備份，儲存服務恢復後不載入舊版', async ({ cad, page }) => {
  await cad.create();
  await expect(cad.status).toContainText('正在暫存');
  await expect(cad.status).toContainText('已自動暫存');
  // 模擬本頁儲存區失效，重新整理後恢復正常。
  await page.evaluate(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
  });
  await page.getByLabel('圖名', { exact: true }).fill('第二版');
  await expect(cad.status).toContainText('正在暫存');
  await expect(cad.status).toContainText('已自動暫存');
  await page.reload();
  await page.locator('#autosave-restore-btn').click();
  await expect(page.locator('#project-name-header')).toHaveValue('第二版');
  expect(await cad.elements()).toHaveLength(41);
});

test('兩種儲存區都無法寫入時顯示失敗，仍可下載完整 JSON', async ({ cad, page }) => {
  await page.evaluate(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'webtrafficcad.autosave') throw new DOMException('full', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  await cad.create();
  await expect(cad.status).toContainText('自動暫存失敗');
  expect(await cad.elements()).toHaveLength(41);
});

test('底圖放不進備援空間時，窄螢幕仍能下載含底圖的完整專案', async ({ cad, page }) => {
  await cad.create();
  const source = await cad.project();
  const image = await page.evaluate(() => document.createElement('canvas').toDataURL());
  source.bgImage = { src: image, widthMeters: 10, heightMeters: 5, x: 0, y: 0 };
  await page.evaluate(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'webtrafficcad.autosave' && JSON.parse(value).project.bgImage) {
        throw new DOMException('full', 'QuotaExceededError');
      }
      write.call(this, key, value);
    };
  });
  await page.setViewportSize({ width: 390, height: 700 });
  await cad.load(source);
  await expect(page.locator('#save-warning')).toContainText('備份未包含底圖');
  await expect(cad.button('下載完整 JSON')).toBeInViewport();
  const exported = JSON.parse(await cad.download(cad.button('下載完整 JSON')));
  expect(exported.bgImage.src).toBe(image);
  await page.reload();
  await expect(page.locator('#autosave-banner')).toContainText('這份暫存不含底圖');
  await page.locator('#autosave-restore-btn').click();
  expect(await cad.elements()).toEqual(source.cad.elements);
});
