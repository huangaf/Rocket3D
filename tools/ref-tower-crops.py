#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""塔架参考图判读辅助（P-16 素材到位后新增）。

把 img/11.webp / img/12.webp 裁切 + 叠网格，输出到 docs/ref-measure/，
用于量取塔架的**相对比例**（平面宽、层高、杆件粗细、平台出挑）与读清细部：
X 支撑形式、层平台护栏、顶部封板、橙色排气管、底部管廊/罐体。

约定同 measure_ref.py：照片无已知长度参照，量得的是比例，需乘占位尺度 D/H。

用法：
    python3 tools/ref-tower-crops.py
"""
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "ref-measure")

FONT_CANDIDATES = [
    "/usr/share/fonts/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/liberation/LiberationSans-Regular.ttf",
]


def font(size=15):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except OSError:
                pass
    return ImageFont.load_default()


def grid(im, step=50, label_every=100):
    """叠像素网格 + 坐标标签（源图坐标系），便于在文档里引用具体像素位置。"""
    d = ImageDraw.Draw(im)
    f = font(14)
    w, h = im.size
    for x in range(0, w + 1, step):
        major = (x % label_every == 0)
        d.line([(x, 0), (x, h)], fill=(255, 255, 0, 130) if major else (255, 255, 0, 60), width=2 if major else 1)
        if major and x + 34 < w:
            d.text((x + 3, 2), str(x), fill=(255, 40, 40), font=f)
    for y in range(0, h + 1, step):
        major = (y % label_every == 0)
        d.line([(0, y), (w, y)], fill=(255, 255, 0, 130) if major else (255, 255, 0, 60), width=2 if major else 1)
        if major and y + 18 < h:
            d.text((3, y + 2), str(y), fill=(40, 90, 255), font=f)
    return im


def crop(src, box, name, scale=1.0, with_grid=True, step=50):
    im = Image.open(os.path.join(ROOT, src)).convert("RGB")
    x0, y0, x1, y1 = box
    c = im.crop((x0, y0, x1, y1))
    if with_grid:
        c = grid(c, step=step, label_every=step * 2)
    if scale != 1.0:
        c = c.resize((int(c.width * scale), int(c.height * scale)), Image.LANCZOS)
    c.save(os.path.join(OUT, name))
    print(f"{name:34s} {c.width}x{c.height}  ← {src}{box}")


def main():
    os.makedirs(OUT, exist_ok=True)
    # img/11（侧视：蓝塔全貌 + 脐带塔 + 避雷塔）
    crop("img/11.webp", (0, 0, 1080, 2241), "11_tower_full_grid.png", scale=0.5, step=100)
    crop("img/11.webp", (430, 0, 1080, 760), "11_blue_top_hoarding.png", scale=1.0, step=50)
    crop("img/11.webp", (430, 700, 1080, 1560), "11_blue_bays_platforms.png", scale=1.0, step=50)
    crop("img/11.webp", (430, 1500, 1080, 2160), "11_blue_base_pipes.png", scale=1.0, step=50)
    crop("img/11.webp", (120, 380, 460, 1900), "11_umbilical_tower.png", scale=1.0, step=50)
    crop("img/11.webp", (0, 0, 260, 2241), "11_lightning_mast.png", scale=0.5, step=50)
    # img/12（仰视：塔在箭后，脐带臂与橙色基座清楚）
    crop("img/12.webp", (0, 0, 1080, 1458), "12_tower_full_grid.png", scale=0.7, step=100)
    crop("img/12.webp", (300, 240, 780, 900), "12_umbilical_arms.png", scale=1.0, step=50)
    crop("img/12.webp", (180, 1050, 1080, 1458), "12_orange_base.png", scale=1.0, step=50)
    crop("img/12.webp", (380, 240, 900, 700), "12_blue_top.png", scale=1.0, step=50)


if __name__ == "__main__":
    main()
