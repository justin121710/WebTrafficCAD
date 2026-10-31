#!/usr/bin/env node
/**
 * 以 Chromium 將報告 HTML 列印成 A4 PDF（含頁尾頁碼）。
 *
 * 用法：node html_to_pdf.cjs report.html report.pdf ["頁尾文字"]
 *
 * 需要 playwright-core 或 playwright（任一）。尋找瀏覽器的順序：
 *   1. 環境變數 CHROME_PATH
 *   2. PLAYWRIGHT_BROWSERS_PATH（或 /opt/pw-browsers）底下的 chromium
 *   3. Playwright 自己安裝的瀏覽器
 * 若都沒有：npm i -D playwright-core 並設定 CHROME_PATH 指向已安裝的 Chrome／Chromium。
 */
const fs = require('fs');
const path = require('path');

function loadPlaywright() {
  for (const name of ['playwright-core', 'playwright']) {
    try { return require(name); } catch { /* 試下一個 */ }
    try { return require(require.resolve(name, { paths: [process.cwd()] })); } catch { /* 試下一個 */ }
  }
  console.error('找不到 playwright-core。請在任一資料夾執行 `npm i playwright-core`，並從該資料夾執行本腳本或設定 NODE_PATH。');
  process.exit(1);
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, '/opt/pw-browsers'].filter(Boolean);
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs.readdirSync(root).filter(d => /^chromium(-\d+)?$/.test(d)).sort().reverse();
    for (const d of dirs) {
      for (const rel of ['chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const p = path.join(root, d, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  return undefined; // 交給 Playwright 使用自己的瀏覽器
}

(async () => {
  const [, , input, output, footer = ''] = process.argv;
  if (!input || !output) {
    console.error('用法：node html_to_pdf.cjs report.html report.pdf ["頁尾文字"]');
    process.exit(1);
  }
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: findChrome() });
  const page = await browser.newPage();
  await page.goto('file://' + path.resolve(input), { waitUntil: 'load' });
  await page.waitForTimeout(800); // 等字型與圖片
  const safe = footer.replace(/[<>&]/g, '');
  await page.pdf({
    path: output,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#888">${safe}${safe ? ' · ' : ''}<span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
  });
  await browser.close();
  console.log('已產生 ' + output);
})().catch(e => { console.error(e); process.exit(1); });
