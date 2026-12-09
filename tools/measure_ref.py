#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""参考图标尺叠加工具（实施步骤 1：整理参考图片并提取建模信息）。

在 img/ 下的参考照片上叠加像素网格与坐标标签，输出到 docs/ref-measure/，
用于从照片中**量取相对比例**（像素比）。

重要约定：照片中没有已知长度的参照物，所以量出来的是"相对比例"，
必须乘以占位总高 H（待补充）才得到米制尺寸。禁止把这些比例当作官方数据。

用法：
    python3 tools/measure_ref.py                 # 处理默认清单
    python3 tools/measure_ref.py img/2.jpeg      # 追加处理指定图片
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "docs", "ref-measure")

# (源图相对路径, 输出用途标签)
DEFAULT_SHEET = [
    ("img/1.webp", "side_elevation"),   # 全箭侧视：级段/助推器/塔架相对比例
    ("img/5.webp", "pad_wide"),        # 远景：活动发射平台 + 脐带塔 + 植被地平线
    ("img/10.jpg", "cz10b_poster"),    # 唯一显式标注 CZ-10B 的信息图（外形轮廓参考）
]

STEP = 50          # 细网格间距（像素，源图坐标系）
LABEL_EVERY = 100  # 带数字标签的粗网格间距
SCALE = 1.6        # 输出放大倍数，保证标签在视觉上可读

FONT_CANDIDATES = [
    "/usr/share/fonts/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/noto/NotoSansCJK-Regular.ttc",
]


def load_font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size), os.path.basename(p)
            except OSError:
                continue
    return ImageFont.load_default(), "builtin-bitmap"


# 局部放大测量：(源图, 标签, x0, y0, x1, y1, 放大倍数, 细网格间距)
# 用于量取直径/级段长度等小尺度特征，坐标为源图像素。
ZOOM_SHEET = [
    ("img/10.jpg", "cz10b_lower", 190, 430, 320, 720, 4.0, 10),
    ("img/5.webp", "pad_lower", 690, 410, 880, 700, 3.0, 10),
    # ↓ P-01 已确认目标为 CZ-10B：对 img/10 做构型判读专用放大
    ("img/10.jpg", "booster_nose_count", 165, 420, 350, 580, 5.0, 10),   # 数助推器头锥
    ("img/10.jpg", "fairing_marks", 205, 190, 300, 460, 5.0, 10),        # 头锥/标识位置
    ("img/10.jpg", "nozzles", 185, 620, 330, 740, 5.0, 10),              # 喷口与尾段
]


def zoom_annotate(rel_src, tag, x0, y0, x1, y1, scale, step):
    src = os.path.join(ROOT, rel_src)
    if not os.path.exists(src):
        print(f"  !! 跳过（文件不存在）：{rel_src}")
        return None

    im = Image.open(src).convert("RGB").crop((x0, y0, x1, y1))
    w, h = im.size
    big = im.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
    d = ImageDraw.Draw(big)
    font, _font_name = load_font(int(13 * scale))

    for gx in range(x0 - (x0 % step), x1 + 1, step):
        px = (gx - x0) * scale
        col = (255, 64, 64) if gx % 50 == 0 else (255, 255, 0)
        d.line([(px, 0), (px, h * scale)], fill=col, width=1)
        if gx % 50 == 0:
            d.text((px + 2, 2), str(gx), fill=(255, 64, 64), font=font)
    for gy in range(y0 - (y0 % step), y1 + 1, step):
        py = (gy - y0) * scale
        col = (255, 64, 64) if gy % 50 == 0 else (255, 255, 0)
        d.line([(0, py), (w * scale, py)], fill=col, width=1)
        if gy % 50 == 0:
            d.text((2, py + 2), str(gy), fill=(0, 140, 255), font=font)

    stem = os.path.splitext(os.path.basename(rel_src))[0]
    out = os.path.join(OUT_DIR, f"{stem}_{tag}_zoom.png")
    big.save(out)
    print(f"  {rel_src} crop({x0},{y0},{x1},{y1}) -> {os.path.relpath(out, ROOT)}")
    return out


def annotate(rel_src, tag):
    src = os.path.join(ROOT, rel_src)
    if not os.path.exists(src):
        print(f"  !! 跳过（文件不存在）：{rel_src}")
        return None

    im = Image.open(src).convert("RGB")
    w, h = im.size
    big = im.resize((int(w * SCALE), int(h * SCALE)), Image.LANCZOS)
    d = ImageDraw.Draw(big)

    font, font_name = load_font(int(15 * SCALE))
    minor = (255, 255, 0, 90)
    major = (255, 64, 64)

    # 细网格
    for x in range(0, w + 1, STEP):
        d.line([(x * SCALE, 0), (x * SCALE, h * SCALE)], fill=minor, width=1)
    for y in range(0, h + 1, STEP):
        d.line([(0, y * SCALE), (w * SCALE, y * SCALE)], fill=minor, width=1)

    # 粗网格 + 坐标标签
    for x in range(0, w + 1, LABEL_EVERY):
        d.line([(x * SCALE, 0), (x * SCALE, h * SCALE)], fill=major, width=1)
        d.rectangle([x * SCALE + 1, 1, x * SCALE + 1 + 42, int(19 * SCALE)], fill=(255, 64, 64))
        d.text((x * SCALE + 3, 2), str(x), fill=(255, 255, 255), font=font)
    for y in range(0, h + 1, LABEL_EVERY):
        d.line([(0, y * SCALE), (w * SCALE, y * SCALE)], fill=major, width=1)
        d.rectangle([1, y * SCALE + 1, int(42), y * SCALE + 1 + int(19 * SCALE)], fill=(0, 140, 255))
        d.text((3, y * SCALE + 2), str(y), fill=(255, 255, 255), font=font)

    stem = os.path.splitext(os.path.basename(rel_src))[0]
    out = os.path.join(OUT_DIR, f"{stem}_{tag}_grid.png")
    big.save(out)
    print(f"  {rel_src} ({w}x{h}) -> {os.path.relpath(out, ROOT)}  font={font_name}")
    return out


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    sheets = list(DEFAULT_SHEET)
    for extra in sys.argv[1:]:
        sheets.append((extra, "custom"))
    made = [p for p in (annotate(s, t) for s, t in sheets) if p]
    zoomed = [p for p in (zoom_annotate(*spec) for spec in ZOOM_SHEET) if p]
    print(f"完成：{len(made)} 张全图标尺 + {len(zoomed)} 张局部放大 -> {os.path.relpath(OUT_DIR, ROOT)}/")


if __name__ == "__main__":
    main()
