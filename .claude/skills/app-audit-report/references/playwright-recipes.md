# Playwright 操作與截圖技巧

## 目錄
1. 安裝與啟動
2. 基本骨架
3. 載入代表性資料
4. 下載匯出檔
5. 多尺寸截圖
6. 取得元素位置作為標註框
7. 畫布座標換算
8. 避免假陽性
9. 非網頁專案

---

## 1. 安裝與啟動

把測試腳本放在暫存目錄（不要污染專案）：

```bash
mkdir -p $SCRATCH/shot && cd $SCRATCH/shot && npm init -y >/dev/null && npm i playwright-core
```

雲端環境常已預裝 Chromium（例如 `/opt/pw-browsers/chromium-*/chrome-linux/chrome`），用 `executablePath` 指向它，**不要**執行 `playwright install`。在背景啟動專案的 dev server（`nohup npm run dev > dev.log 2>&1 &`），等待就緒後再跑腳本；容器重啟後 server 會停掉，記得重開。

## 2. 基本骨架

```js
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const ctx = await b.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://localhost:3000/');
  await p.waitForTimeout(1200);
  await p.screenshot({ path: __dirname + '/01_initial.png' });
  // 列出可互動元素與其說明，幫助了解介面
  console.log(await p.$$eval('button', els => els.map(e => {
    const r = e.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height].map(Math.round).join(',') + ' | ' + (e.title || '') + ' | ' + e.textContent.trim().slice(0, 30);
  }).join('\n')));
  console.log('errors', errs);
  await b.close();
})();
```

## 3. 載入代表性資料

優先用專案自己的「開啟檔案」功能載入你準備的範例檔（JSON、CSV 等），結果穩定且可重現：

```js
await (await p.$('input[type=file][accept*="json"]')).setInputFiles(__dirname + '/scene.json');
```

範例資料要涵蓋每一種物件／功能，並放在合理位置（像真實案例），這樣同一份資料可以同時用於截圖、匯出驗證與修正後的回歸測試。

## 4. 下載匯出檔

```js
const [d] = await Promise.all([p.waitForEvent('download'), p.click('#export-btn')]);
await d.saveAs(__dirname + '/out.dxf');
```

另一個有用的技巧：透過「儲存專案」下載目前狀態的 JSON，就能精確讀出物件數量與座標，作為行為測試的判斷依據（例如「按 Esc 後是否建立了 1 條線」）。

## 5. 多尺寸截圖

```js
for (const [w, h] of [[1600, 900], [1366, 768], [1024, 768], [390, 844]]) {
  const pg = await b.newPage({ viewport: { width: w, height: h } });
  // …載入同一份資料…
  await pg.screenshot({ path: `${__dirname}/vp_${w}x${h}.png` });
  console.log(w, await pg.evaluate(() => [document.documentElement.scrollWidth, innerWidth])); // 是否水平溢出
  await pg.close();
}
```

## 6. 取得元素位置作為標註框

```js
const boxes = await p.$$eval('[id]', els => els.map(e => {
  const r = e.getBoundingClientRect();
  return { id: e.id, box: [r.x - 4, r.y - 4, r.width + 8, r.height + 8].map(Math.round) };
}));
```

## 7. 畫布座標換算

畫布類應用（CAD、地圖、圖表）要從狀態列或原始碼找出 zoom 與原點，寫成函式：

```js
const W = (x, y) => [cx + zoom * x, cy - zoom * y]; // 世界座標 → 螢幕
await p.mouse.move(...W(-20, 0)); await p.mouse.click(...W(-20, 0));
```

注意：程式可能在載入或第一次繪製時自動縮放，換算前先確認目前的縮放比例（讀狀態列文字或截圖確認）。

## 8. 避免假陽性

| 現象 | 先排除 |
|---|---|
| 「訊息不會消失」 | 是否等待超過程式的計時器時間？ |
| 「點擊位置不對」 | 點擊前有沒有先 `mouse.move`？程式可能只在 pointermove 時計算鎖點或 hover |
| 「功能沒反應」 | 選擇器是否點到被遮住的元素？是否有彈出層攔截？用截圖確認 |
| 「選單打不開」 | 是否被瀏覽器事件（如 contextmenu）立即關閉？讀原始碼確認事件順序 |
| 「數量不對」 | 測試步驟本身是否改變了選取或狀態？ |

只有在讀過原始碼、或最小重現腳本確認後，才把問題寫成定論。

## 9. 非網頁專案

- **CLI**：用實際指令跑各種輸入（正常、邊界、錯誤），擷取 stdout/stderr 與結束碼；「截圖」改為終端輸出片段或產出檔。
- **函式庫／API**：寫小程式呼叫公開介面，比對文件說明與實際行為；用 `curl` 或測試客戶端打 API，記錄回應。
- **桌面或行動 App**：若無法自動操作，請使用者提供截圖或錄影，並在報告中註明哪些部分未能實測。
