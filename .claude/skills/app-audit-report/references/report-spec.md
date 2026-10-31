# 報告規格（report.json）

`scripts/build_report.py` 讀這份 JSON 產生 HTML，再由 `scripts/html_to_pdf.cjs` 列印成 PDF。圖片路徑一律相對於 JSON 檔所在目錄（建議把截圖放在同層的 `img/`）。

## 目錄
1. 最小範例
2. 頂層欄位
3. 區塊類型
4. 標註座標怎麼算
5. 建議章節結構
6. 撰寫原則

---

## 1. 最小範例

```json
{
  "title": "MyApp 不足之處分析與改善建議報告",
  "subtitle": "操作流程 · 操作邏輯 · 介面 · 正確性",
  "meta": [["分析對象", "org/myapp（main，commit abc1234）"], ["分析日期", "2026-10-31"],
           ["分析方式", "原始碼審閱、實際操作截圖、輸出檔以第三方工具驗證"]],
  "summary": {
    "intro": "<p>一句話說明現況與最關鍵的問題。</p>",
    "top": [{"text": "匯出 PNG 時<b>指向線消失</b>", "severity": "高", "section": "4.2"}]
  },
  "sections": [
    {"title": "操作流程", "blocks": [
      {"type": "figure", "id": "first", "image": "img/01.png", "caption": "初始畫面（1600×900）",
       "annotations": [{"box": [2, 196, 106, 640], "text": "工具列只有圖示，沒有文字。"}]},
      {"type": "issue", "code": "UX-01", "title": "首次繪製自動跳鏡頭", "severity": "中",
       "current": "見 {{fig:first}}……", "impact": "……", "fix": "……"}
    ]}
  ],
  "disclaimer": "本報告之法規描述僅供參考，請以主管機關最新公告為準。"
}
```

## 2. 頂層欄位

| 欄位 | 必填 | 說明 |
|---|---|---|
| `title` | ✔ | 封面大標（可含 `<br>`） |
| `subtitle` |  | 封面副標 |
| `meta` |  | 封面資訊表，`[["標籤","內容(HTML)"], ...]` |
| `summary` |  | `{title?, intro?(HTML), top?:[{text, severity, section}], toc?:true}` |
| `sections` | ✔ | 各章 `{title, pagebreak?:true, blocks:[...]}`；章節自動編號（`number_sections:false` 可關閉） |
| `disclaimer` |  | 文末說明（HTML） |
| `brand_color` / `accent_color` |  | 主色、輔色，預設深藍／藍 |
| `lang` |  | 預設 `zh-Hant` |

嚴重度可用 `高／中／低`（或 `high／medium／low`）。

## 3. 區塊類型

| type | 欄位 | 用途 |
|---|---|---|
| `p` | `html` | 段落 |
| `h3` | `text` | 小節標題 |
| `list` | `items[]`(HTML), `ordered?` | 清單 |
| `table` | `headers[]`, `rows[[...]]`(HTML), `widths?[]` | 表格（對照表、藍圖） |
| `figure` | `image`, `caption`, `annotations?[]`, `crop?[x,y,w,h]`, `id?` | 標註截圖 |
| `figures` | `items[]`（多個 figure） | 並排兩張圖（前後對照） |
| `issue` | `code`, `title`, `severity`, `current`, `impact`, `fix`, `html?` | 問題卡（現況／影響／建議） |
| `note` | `html` | 黃色提示框（例如「待查證」說明） |
| `ok` | `html` | 綠色框（做得好的地方） |
| `html` | `html` | 任意 HTML（例如自畫的 SVG 介面示意圖） |
| `pagebreak` | — | 強制換頁 |

`annotations` 每項：`{"box": [x, y, w, h], "text": "說明（HTML）", "color": "#e5244b"}`。框的左上角會自動加上編號，圖下列出對應說明。不需要說明的參考框（例如「這是基準」）可用不同顏色，例如藍色 `#1f7ac2`。

圖號自動遞增；在任何文字中寫 `{{fig:id}}` 會被換成「圖 N」，避免手動編號出錯。

`crop` 只顯示圖的一部分（座標仍用原圖像素），適合放大局部細節。

## 4. 標註座標怎麼算

座標是**原始截圖的像素**（左上為原點）。三種常用取得方式：

1. **DOM 元素**：截圖時同時用 Playwright 取得 `getBoundingClientRect()`，直接當作 box（外擴 4～6 px 更好看）。
2. **畫布／地圖上的世界座標**：截圖時記下換算公式，例如 `sx = cx + zoom*x`、`sy = cy - zoom*y`，寫一個小函式把世界座標範圍轉成 box。
3. **圖表或重繪圖**：用繪圖程式（matplotlib）的 `transData` 取得資料座標對應的像素，再扣掉裁切邊界。

畫完一定要看 PDF 確認框的位置——座標換算錯誤是最常見的排版問題。

## 5. 建議章節結構

依專案調整，但通常是：

0. 摘要（Top 10 問題表＋目錄）
1. 專案現況概述（技術架構、主要模組、功能清單、文件狀況）
2. 操作流程（使用者體驗）
3. 操作邏輯與正確性（含領域規範對照表、缺少的功能）
4. 輸出成果（交付物實測）
5. 介面與版面（多尺寸截圖）
6. 實務便利性（缺少的工作流程）
7. 程式架構與維護性（含「做得好的地方」）
8. 改善藍圖（短／中／長期表格）＋建議介面示意圖
9. 附錄：測試方法、可重現步驟、確認沒問題的項目

## 6. 撰寫原則

- **每條發現有證據**：圖號、實測數字、或 `path:line`。沒有證據的推測寫成「疑似」並說明。
- **寫具體數字**：「段長 3.74／5.04 m」勝過「虛線不準」。
- **建議要能直接動手**：指出改哪裡、怎麼改、為什麼這樣改比較好；結構性問題給根因修法。
- **區分事實與待查證**：軟體實測值是事實；外部規範若無原文可查，標「請以最新版本核對」，並建議做成可調參數。
- **術語用使用者的語言**：寫給工程師或業主看，不寫內部變數名（必要時放在 `<code>` 中當補充）。
- **公平**：附上做得好的地方，讓讀者知道哪些該保留。
