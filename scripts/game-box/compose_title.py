"""Print a game title onto a generated box shot with a real font.

Image models misdraw rare CJK glyphs (e.g. 掰). For those boxes the model renders
the box with no lettering, and this script prints the title onto the front face
and the left side panel through a perspective warp, so the glyphs are exact.

usage: compose_title.py IN OUT TITLE --front x,y x,y x,y x,y --side x,y x,y x,y x,y
quads are TL TR BR BL in IN pixel space.
"""
import argparse

from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc'
FILL = (247, 236, 212, 255)
STROKE = (74, 44, 20, 200)
SHADOW = (40, 22, 8, 150)


def quad(vals):
    pts = [tuple(float(n) for n in v.split(',')) for v in vals]
    if len(pts) != 4:
        raise SystemExit(f'quad needs 4 points, got {len(pts)}')
    return pts


def coeffs(src, dst):
    # PIL PERSPECTIVE maps output(dst) -> input(src); solve 8 unknowns.
    import numpy as np

    rows, rhs = [], []
    for (x, y), (u, v) in zip(dst, src):
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); rhs.append(u)
        rows.append([0, 0, 0, x, y, 1, -v * x, -v * y]); rhs.append(v)
    return np.linalg.solve(np.array(rows), np.array(rhs)).tolist()


def text_layer(w, h, title, vertical, size, top):
    layer = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    font = ImageFont.truetype(FONT, size, index=0)
    stroke = max(2, size // 18)
    shadow = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d, ds = ImageDraw.Draw(layer), ImageDraw.Draw(shadow)
    if vertical:
        y = top
        for ch in title:
            cw = d.textlength(ch, font=font)
            x = (w - cw) / 2
            ds.text((x + 2, y + 3), ch, font=font, fill=SHADOW)
            d.text((x, y), ch, font=font, fill=FILL, stroke_width=stroke, stroke_fill=STROKE)
            y += size * 1.12
    else:
        tw = d.textlength(title, font=font)
        x = (w - tw) / 2
        off = max(3, size // 14)
        ds.text((x + off, top + off), title, font=font, fill=SHADOW)
        d.text((x, top), title, font=font, fill=FILL, stroke_width=stroke, stroke_fill=STROKE)
    shadow = shadow.filter(ImageFilter.GaussianBlur(max(2, size // 16)))
    return Image.alpha_composite(shadow, layer)


def paste(base, layer, q):
    w, h = layer.size
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    warped = layer.transform(base.size, Image.PERSPECTIVE, coeffs(src, q), Image.BICUBIC)
    return Image.alpha_composite(base, warped)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('dst'); ap.add_argument('title')
    ap.add_argument('--front', nargs=4, required=True)
    ap.add_argument('--side', nargs=4, required=True)
    ap.add_argument('--front-scale', type=float, default=0.56, help='title width / face width')
    a = ap.parse_args()
    base = Image.open(a.src).convert('RGBA')
    fq, sq = quad(a.front), quad(a.side)
    fw = int(max(fq[1][0] - fq[0][0], fq[2][0] - fq[3][0]))
    fh = int(max(fq[3][1] - fq[0][1], fq[2][1] - fq[1][1]))
    size = int(fw * a.front_scale / len(a.title))
    base = paste(base, text_layer(fw, fh, a.title, False, size, int(fh * 0.035)), fq)
    sw = int(max(sq[1][0] - sq[0][0], sq[2][0] - sq[3][0]) * 1.8)
    sh = int(max(sq[3][1] - sq[0][1], sq[2][1] - sq[1][1]))
    base = paste(base, text_layer(sw, sh, a.title, True, int(sw * 0.55), int(sh * 0.08)), sq)
    base.convert('RGB').save(a.dst)
    print(a.dst, base.size)


if __name__ == '__main__':
    main()
