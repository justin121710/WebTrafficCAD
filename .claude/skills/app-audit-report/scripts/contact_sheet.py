#!/usr/bin/env python3
"""
把 PDF 每頁轉成縮圖並拼成總覽圖（每張 8 頁），用來快速檢查排版。

用法：
    python3 contact_sheet.py report.pdf out_prefix [--dpi 50] [--pages 3-5 --dpi 100]

需要 poppler 的 pdftoppm 與 Pillow。輸出：out_prefix-sheetN.png
（指定 --pages 時改為輸出該範圍的單頁大圖 out_prefix-page-N.png，用來細看標註）。
"""
import argparse
import glob
import os
import subprocess
import sys
import tempfile


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pdf')
    ap.add_argument('prefix')
    ap.add_argument('--dpi', type=int, default=50)
    ap.add_argument('--pages', help='例如 3-5；只輸出這些頁的單頁圖')
    a = ap.parse_args()
    try:
        from PIL import Image
    except ImportError:
        sys.exit('需要 Pillow：pip install pillow')
    with tempfile.TemporaryDirectory() as tmp:
        cmd = ['pdftoppm', '-r', str(a.dpi), '-png']
        if a.pages:
            first, _, last = a.pages.partition('-')
            cmd += ['-f', first, '-l', last or first]
        cmd += [a.pdf, os.path.join(tmp, 'p')]
        try:
            subprocess.run(cmd, check=True)
        except FileNotFoundError:
            sys.exit('找不到 pdftoppm，請安裝 poppler-utils')
        files = sorted(glob.glob(os.path.join(tmp, 'p-*.png')))
        if a.pages:
            for f in files:
                n = int(os.path.basename(f)[2:-4])
                out = f'{a.prefix}-page-{n}.png'
                Image.open(f).save(out)
                print(out)
            return
        ims = [Image.open(f).convert('RGB') for f in files]
        if not ims:
            sys.exit('PDF 沒有頁面')
        w, h = ims[0].size
        for k in range(0, len(ims), 8):
            sheet = Image.new('RGB', (w * 4, h * 2), 'white')
            for i, im in enumerate(ims[k:k + 8]):
                sheet.paste(im, ((i % 4) * w, (i // 4) * h))
            out = f'{a.prefix}-sheet{k // 8 + 1}.png'
            sheet.save(out)
            print(out)
        print(f'共 {len(ims)} 頁')


if __name__ == '__main__':
    main()
