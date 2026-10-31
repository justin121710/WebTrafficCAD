#!/usr/bin/env python3
"""
把報告規格（JSON）轉成可列印的 HTML：標註截圖（編號框＋圖下說明）、問題卡、表格、封面、目錄。

用法：
    python3 build_report.py report.json report.html

規格說明見 references/report-spec.md。圖片路徑相對於 JSON 檔所在目錄。
只用 Python 標準庫；若有 Pillow 會用來讀 JPEG 尺寸。
"""
import json
import os
import struct
import sys
import html as _html

SEV_CLASS = {'高': 'h', '中': 'm', '低': 'l', 'high': 'h', 'medium': 'm', 'low': 'l'}
DEFAULT_COLOR = '#e5244b'

CJK_FONT_CANDIDATES = [
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
    '/System/Library/Fonts/PingFang.ttc',
    '/Library/Fonts/Arial Unicode.ttf',
    'C:/Windows/Fonts/msjh.ttc',
]


def esc(s):
    return _html.escape(str(s), quote=True)


def image_size(path):
    """回傳 (寬, 高)。PNG 直接讀檔頭；其他格式需要 Pillow。"""
    with open(path, 'rb') as f:
        head = f.read(24)
    if head[:8] == b'\x89PNG\r\n\x1a\n':
        return struct.unpack('>II', head[16:24])
    try:
        from PIL import Image
        with Image.open(path) as im:
            return im.size
    except ImportError:
        raise SystemExit(f'無法讀取 {path} 的尺寸：非 PNG 圖片需要安裝 Pillow（pip install pillow），或改用 PNG 截圖。')


class Builder:
    def __init__(self, spec, base_dir):
        self.spec = spec
        self.base = base_dir
        self.fig_no = 0
        self.fig_ids = {}

    # ------------------------------------------------------------ figures
    def figure(self, b, width='100%'):
        self.fig_no += 1
        n = self.fig_no
        if b.get('id'):
            self.fig_ids[b['id']] = n
        src = b['image']
        path = os.path.join(self.base, src)
        W, H = image_size(path)
        cx, cy, cw, ch = b.get('crop') or (0, 0, W, H)
        r = max(cw * 0.016, 11)
        fs = r * 1.15
        uri = 'file://' + os.path.abspath(path)
        parts = [f'<svg class="shot" viewBox="{cx} {cy} {cw} {ch}" style="width:{width}" xmlns="http://www.w3.org/2000/svg">',
                 f'<image href="{esc(uri)}" x="0" y="0" width="{W}" height="{H}"/>']
        legend = []
        for i, a in enumerate(b.get('annotations', []), 1):
            x, y, w, h = a['box']
            color = a.get('color', DEFAULT_COLOR)
            parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" fill="{color}" fill-opacity="0.08" '
                         f'stroke="{color}" stroke-width="3" vector-effect="non-scaling-stroke"/>')
            # 編號圓點放在框的左上角，並夾在可視範圍內
            ccx = max(cx + r + 2, min(x, cx + cw - r - 2))
            ccy = max(cy + r + 2, min(y, cy + ch - r - 2))
            parts.append(f'<circle cx="{ccx}" cy="{ccy}" r="{r}" fill="{color}" stroke="#fff" stroke-width="2" vector-effect="non-scaling-stroke"/>')
            parts.append(f'<text x="{ccx}" y="{ccy + fs * 0.36}" font-size="{fs}" text-anchor="middle" fill="#fff" font-weight="700" font-family="sans-serif">{i}</text>')
            if a.get('text'):
                legend.append(f'<li><span class="num" style="background:{color}">{i}</span><span>{a["text"]}</span></li>')
        parts.append('</svg>')
        leg = f'<ol class="legend">{"".join(legend)}</ol>' if legend else ''
        cap = f'<figcaption>圖 {n}　{b.get("caption", "")}</figcaption>'
        return f'<figure>{"".join(parts)}{cap}{leg}</figure>'

    # ------------------------------------------------------------ blocks
    def block(self, b):
        t = b.get('type')
        if t == 'p':
            return f'<p>{b["html"]}</p>'
        if t == 'h3':
            return f'<h3>{esc(b["text"])}</h3>'
        if t == 'html':
            return b['html']
        if t == 'note':
            return f'<div class="note">{b["html"]}</div>'
        if t == 'ok':
            return f'<div class="ok">{b["html"]}</div>'
        if t == 'list':
            tag = 'ol' if b.get('ordered') else 'ul'
            return f'<{tag}>' + ''.join(f'<li>{x}</li>' for x in b['items']) + f'</{tag}>'
        if t == 'figure':
            return self.figure(b)
        if t == 'figures':
            return '<div class="two">' + ''.join(self.figure(f) for f in b['items']) + '</div>'
        if t == 'table':
            ws = b.get('widths') or []
            cells = []
            for i, h in enumerate(b['headers']):
                style = f' style="width:{ws[i]}"' if i < len(ws) and ws[i] else ''
                cells.append(f'<th{style}>{esc(h)}</th>')
            head = ''.join(cells)
            rows = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in row) + '</tr>' for row in b['rows'])
            return f'<table class="grid"><tr>{head}</tr>{rows}</table>'
        if t == 'issue':
            sev = b.get('severity', '中')
            cls = SEV_CLASS.get(sev, 'm')
            body = ''
            if any(k in b for k in ('current', 'impact', 'fix')):
                body = '<table class="pwf">'
                for k, label in (('current', '現況'), ('impact', '影響'), ('fix', '建議')):
                    if b.get(k):
                        body += f'<tr><th>{label}</th><td>{b[k]}</td></tr>'
                body += '</table>'
            if b.get('html'):
                body += b['html']
            return (f'<div class="issue"><div class="ih"><span class="code">{esc(b.get("code", ""))}</span>'
                    f'<span class="it">{esc(b["title"])}</span><span class="sev {cls}">嚴重度：{esc(sev)}</span></div>{body}</div>')
        if t == 'pagebreak':
            return '<div class="pb"></div>'
        raise SystemExit(f'未知的區塊類型：{t}')

    # ------------------------------------------------------------ document
    def build(self):
        s = self.spec
        out = []
        # 封面
        meta_rows = ''.join(f'<tr><td>{esc(k)}</td><td>{v}</td></tr>' for k, v in s.get('meta', []))
        out.append(f'''<div class="cover"><div class="band"></div>
<h1>{s["title"]}</h1>
<div class="sub">{s.get("subtitle", "")}</div>
<table>{meta_rows}</table></div>''')
        # 摘要
        summ = s.get('summary')
        sections = s.get('sections', [])
        if summ:
            out.append(f'<h2>{esc(summ.get("title", "摘要"))}</h2>')
            if summ.get('intro'):
                out.append(summ['intro'])
            top = summ.get('top', [])
            if top:
                rows = ''.join(
                    f'<tr><td>{i}</td><td>{x["text"]}</td><td><span class="sev {SEV_CLASS.get(x.get("severity", "中"), "m")}">{esc(x.get("severity", "中"))}</span></td><td>{esc(x.get("section", ""))}</td></tr>'
                    for i, x in enumerate(top, 1))
                out.append(f'<table class="grid"><tr><th style="width:6%">#</th><th>最重要的問題</th><th style="width:11%">嚴重度</th><th style="width:12%">章節</th></tr>{rows}</table>')
            if summ.get('toc', True) and sections:
                out.append('<h3>目錄</h3><ol class="toc">' + ''.join(f'<li>{esc(sec["title"])}</li>' for sec in sections) + '</ol>')
        # 各章
        for i, sec in enumerate(sections, 1):
            numbered = s.get('number_sections', True)
            title = f'{i}. {sec["title"]}' if numbered else sec['title']
            pb = ' class="pb"' if sec.get('pagebreak', True) else ''
            out.append(f'<h2{pb}>{esc(title)}</h2>')
            for b in sec.get('blocks', []):
                out.append(self.block(b))
        if s.get('disclaimer'):
            out.append(f'<p class="disclaimer">{s["disclaimer"]}</p>')
        body = '\n'.join(out)
        # 內文中的 {{fig:id}} 換成實際圖號
        for fid, n in self.fig_ids.items():
            body = body.replace('{{fig:%s}}' % fid, f'圖 {n}')
        return body


CSS = """
@page { size: A4; margin: 16mm 14mm 16mm 14mm; }
* { box-sizing: border-box; }
body { font-family: 'ReportCJK', 'Noto Sans CJK TC', 'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif; color: #1d2330; font-size: 10.2pt; line-height: 1.62; margin: 0; }
h1 { font-size: 22pt; margin: 0 0 6px; color: var(--brand); text-wrap: balance; }
h2 { font-size: 15pt; color: var(--brand); border-bottom: 2.5px solid var(--brand); padding-bottom: 4px; margin: 26px 0 12px; page-break-after: avoid; }
h3 { font-size: 12pt; color: var(--brand2); margin: 18px 0 8px; page-break-after: avoid; }
p { margin: 6px 0; text-align: justify; }
.cover { height: 255mm; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }
.cover .sub { font-size: 13pt; color: #48607d; margin-bottom: 26px; }
.cover table { border-collapse: collapse; font-size: 10.5pt; width: 85%; }
.cover td { padding: 6px 10px; border-bottom: 1px solid #d6dde8; vertical-align: top; }
.cover td:first-child { color: #5a6b80; width: 26%; white-space: nowrap; }
.band { background: linear-gradient(90deg, var(--brand), var(--brand2)); height: 10px; width: 100%; margin-bottom: 26px; border-radius: 3px; }
figure { margin: 10px 0 14px; page-break-inside: avoid; }
svg.shot { display: block; border: 1px solid #b9c4d3; border-radius: 4px; background: #111; }
figcaption { font-size: 9pt; color: #4a5a70; margin-top: 4px; text-align: center; }
ol.legend { margin: 6px 0 0; padding: 0; list-style: none; font-size: 9.2pt; }
ol.legend li { margin: 3px 0; display: flex; gap: 6px; align-items: flex-start; }
.num { flex: none; display: inline-block; width: 17px; height: 17px; border-radius: 50%; color: #fff; font-size: 8.5pt; text-align: center; line-height: 17px; font-weight: 700; margin-top: 2px; }
.issue { border: 1px solid #cfd8e4; border-left: 5px solid var(--brand2); border-radius: 4px; padding: 8px 12px; margin: 10px 0; page-break-inside: avoid; background: #fbfcfe; }
.ih { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.code { font-family: monospace; background: var(--brand); color: #fff; padding: 1px 6px; border-radius: 3px; font-size: 9pt; }
.it { font-weight: 700; font-size: 10.8pt; flex: 1; }
.sev { font-size: 8.5pt; padding: 1px 7px; border-radius: 10px; color: #fff; white-space: nowrap; }
.sev.h { background: #d62839; } .sev.m { background: #e08a00; } .sev.l { background: #4a8a3a; }
table.pwf { width: 100%; border-collapse: collapse; font-size: 9.6pt; }
table.pwf th { width: 44px; vertical-align: top; text-align: left; color: var(--brand2); padding: 3px 4px; white-space: nowrap; }
table.pwf td { padding: 3px 4px; }
table.grid { width: 100%; border-collapse: collapse; font-size: 9.1pt; margin: 8px 0; }
table.grid th { background: var(--brand); color: #fff; padding: 5px 6px; text-align: left; font-weight: 600; }
table.grid td { border-bottom: 1px solid #d6dde8; padding: 4px 6px; vertical-align: top; }
table.grid tr:nth-child(even) td { background: #f4f7fb; }
table.grid tr { page-break-inside: avoid; }
.note { background: #fff8e6; border: 1px solid #f0d58a; padding: 8px 12px; border-radius: 4px; font-size: 9.3pt; margin: 10px 0; }
.ok { background: #eef8ee; border: 1px solid #a9d4a6; padding: 8px 12px; border-radius: 4px; font-size: 9.3pt; margin: 10px 0; }
code { font-family: monospace; background: #eef1f6; padding: 0 3px; border-radius: 2px; font-size: 8.9pt; }
.pb { page-break-before: always; }
.two { display: flex; gap: 10px; } .two > figure { flex: 1; min-width: 0; }
ul, ol { margin: 4px 0 4px 18px; padding: 0; } li { margin: 2px 0; }
.toc li { margin: 3px 0; }
.disclaimer { margin-top: 14px; color: #5a6b80; font-size: 9pt; }
"""


def find_cjk_font():
    for p in CJK_FONT_CANDIDATES:
        if os.path.exists(p):
            return p
    return None


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)
    spec_path, out_path = sys.argv[1], sys.argv[2]
    with open(spec_path, encoding='utf-8') as f:
        spec = json.load(f)
    body = Builder(spec, os.path.dirname(os.path.abspath(spec_path))).build()
    brand = spec.get('brand_color', '#0b3a6e')
    brand2 = spec.get('accent_color', '#1f7ac2')
    font = find_cjk_font()
    face = f"@font-face {{ font-family: 'ReportCJK'; src: url('file://{font}'); }}" if font else ''
    if not font:
        print('警告：找不到 CJK 字型檔，將使用系統預設字型；若 PDF 中文顯示為方塊，請安裝 Noto Sans CJK 或文泉驛字型。', file=sys.stderr)
    doc = (f'<!doctype html><html lang="{spec.get("lang", "zh-Hant")}"><head><meta charset="utf-8">'
           f'<title>{esc(spec.get("doc_title", spec["title"]))}</title>'
           f'<style>{face}:root{{--brand:{brand};--brand2:{brand2};}}{CSS}</style></head><body>{body}</body></html>')
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write(doc)
    print(f'已產生 {out_path}')


if __name__ == '__main__':
    main()
