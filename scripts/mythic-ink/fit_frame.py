"""Ink mythic sets, step 2: fit a set's frame into the 8 % box (`AVATAR_FRAME_OVERFLOW = 0.08`).

usage: python3 scripts/mythic-ink/fit_frame.py <work dir> <set key> [<set key> …]

Replaces `<work>/<set>/frame.png` (from `cut_set.py`) with the frame in box coordinates and sets
`meta.json` frame.fit; the cut frame and its meta are kept as `frame.cut.png` / `meta.cut.json`.

（以下为收框做法原文，2026-12-05 收框样张定稿时写下。）

坐标：头像边长记 1，中心为 0，头像边在 ±0.5，8% 盒子在 ±0.58。输出图就是这个盒子（边长 1.16）。
做法（全部是确定的几何操作，没有 AI 重绘；重生成的框只是换了 source）：
 1. source：默认是 cut_set.py 切出的 frame.png（按 frame_geom 摆进头像坐标）；FIT[set]['raw'] 指定时用重生成的原图
    （assets/mythic/raw/<avatarId>/frame-refit.webp），
    白底抠图后找最大内部透明块当框洞，把洞的外接框对到 ±0.45（与 frame_geom 的「洞对齐头像 90%」同一口径）。
 2. patch / erase：在 source 上先把要搬走的装饰原地补成框条（从同一边平移来的框条段）或抹掉。
 3. 框条变薄：x、y 两个方向各自做分段线性重映射（可分离，所以四边、四角连续不断）：
      |c| ≤ 0.455           原样（框洞内沿和头像不动）
      0.455 < |c| ≤ 0.572   ← source [0.455, B_side]（框条整体压薄，B_side＝该边框条外沿）
      0.572 < |c| ≤ 0.58    ← source [B_side, B_side+0.012]（保留框条外沿那一笔墨线）
    B_side 默认自动量：该边中段 70% 的覆盖率（alpha>0.16 的比例）先升过 60%（框条内沿）后第一次跌破 60% 的位置（只算框条、不算稀疏的外伸装饰）。
    框条以外的装饰在这一步全部丢掉——要保留的装饰必须走第 4 步。
 4. sprite：把装饰（如狼头骨月轮、胡狼天秤、钟楼尖顶）从原 source 里框出来，等比缩小后贴回盒子内指定位置
    （坐标同上，target=(中心 x, 顶边 y)，scale＝缩放比例），可水平翻转。
 4b. round=r：在贴 sprite 之前把框条外轮廓裁成圆角方形（m3、s5 原图角上有杂物）。
 5. 最后整体可水平翻转（m4：让龙头离开右上角宠物位）。
 6. 让头检查：神话头像统一取景，头顶留白 AVATAR_TOP_MARGIN（sets.py，cut_avatar.py 按它取景），
    居中的头顶落在 y = -0.5 + AVATAR_TOP_MARGIN、|x| ≤ HEAD_HALF_WIDTH 一带。框在这一带里
    伸到 HEAD_TOP - HEAD_CLEARANCE 以下（alpha > 0.16）就直接失败，报出最低点；顶饰要缩小或改位，不给头像单独下移。
"""
import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from sets import AVATAR_TOP_MARGIN, RAW, SETS

HOLES = json.loads((Path(__file__).resolve().parent / 'holes.json').read_text())
LIMIT = 0.08
N = 1160                      # 输出边长 px（头像边长 1000px）
A_ID, T_BAR, E = 0.455, 0.572, 0.58
# 让头检查（文件头第 6 步）。坐标单位是头像边长。
# HEAD_TOP：统一取景的头顶 y（cut_avatar.py 让头像最高点落在 AVATAR_TOP_MARGIN 处）。
# HEAD_HALF_WIDTH：只量头顶正上方。prompt 要求头约占画高 20–25%、头肩居中，头宽约 0.16–0.2，
#   ±0.08 是头顶弧线最高的一段；更宽的带会量到两侧的发梢、角和道具，它们可以和框条重叠。
# HEAD_CLEARANCE：框与头顶之间至少留的距离，头像边长的 2.5%（座位头像 76–80 CSS px 时约 2 px），
#   低于这个距离，框条描边在手机上就贴住头顶轮廓。
HEAD_TOP = -0.5 + AVATAR_TOP_MARGIN
HEAD_HALF_WIDTH = 0.08
HEAD_CLEARANCE = 0.025

# 每套的收框配置（坐标都是头像中心坐标，见文件头）
FIT = {
 # s1 狼头骨月轮顶边已贴 8% 盒子上沿，只能整体缩小让头；erase 抹掉框洞内补框条留下的两道内角阴影弧（原先藏在大徽章后面）。
 's1': dict(sprites=[dict(box=(-0.22, -0.82, 0.22, -0.37), target=(0, -0.579), scale=0.38,
                          keep=[(-0.21, -0.82, 0.21, -0.585), (-0.115, -0.6, 0.115, -0.36)])],
            patches=[dict(box=(-0.23, -0.82, 0.0, -0.37), shift=(-0.2, 0)),
                     dict(box=(0.0, -0.82, 0.23, -0.37), shift=(0.2, 0))],
            erase=[(-0.26, -0.445, 0.26, -0.30)]),
 's2': dict(sprites=[dict(box=(0.28, -0.47, 0.56, -0.11), target=(0.45, -0.04), scale=0.72)],
            patches=[dict(box=(0.25, -0.62, 0.65, -0.22), shift=(0, 0), flipx=True),
                     dict(box=(0.25, -0.31, 0.65, -0.08), shift=(0, 0.22))]),
 's3': dict(sprites=[dict(box=(-0.66, -1.0, 0.66, -0.63), target=(0, -0.579), scale=0.42)]),
 's4': dict(raw=True),
 's5': dict(round=0.12),
 's6': dict(sprites=[dict(box=(-0.33, -0.86, 0.33, -0.555), target=(0, -0.579), scale=0.34,
                          keep=[(-0.33, -0.86, 0.33, -0.56)]),
                     dict(box=(-0.075, -0.56, 0.075, -0.37), target=(0, -0.535), scale=0.85),  # 钟原大小，上收进尖顶让头
                     dict(box=(0.38, 0.46, 0.54, 0.76), target=(0.47, 0.36), scale=0.62)],
            patches=[dict(box=(-0.36, -0.64, 0.36, -0.36), shift=(0, 0), flipy=True)]),
 # s7 鸟头骨顶边已贴 8% 盒子上沿，只能缩小让头：box 顶 -0.67 是原图里徽章内容的实际上沿；
 # erase 抹掉框洞内原喙尖残影和框条右段垂进框洞的一簇排线（原先藏在大徽章后面）。
 's7': dict(sprites=[dict(box=(-0.14, -0.67, 0.14, -0.24), target=(0, -0.579), scale=0.38,
                          keep=[(-0.14, -0.67, 0.14, -0.59), (-0.105, -0.6, 0.105, -0.24)])],
            patches=[dict(box=(-0.14, -0.70, 0.14, -0.24), shift=(0.28, 0))],
            erase=[(-0.11, -0.445, 0.15, -0.17)]),
 's8': dict(raw=True,
            sprites=[dict(box=(-0.74, -0.84, -0.05, -0.2), target=(-0.405, -0.579), scale=0.5,
                          keep=[(-0.74, -0.84, -0.05, -0.615), (-0.74, -0.62, -0.6, -0.2)]),
                     dict(box=(-0.13, -0.82, 0.18, -0.6), target=(0.03, -0.579), scale=0.45)]),
 # m1 王冠顶边已贴 8% 盒子上沿，只能整体缩小让头。第三块 patch 补中缝：左右两块在 x=0 相接处羽化都趋零，
 # 原王冠的红宝石会从缝里透出来（原先藏在大王冠后面）；erase 抹掉框洞内补框条留下的阴影弧，
 # 左右与下边穿过框口右上角的水彩晕染，用渐变边（soft='lrb'），不切出直边。
 'm1': dict(sprites=[dict(box=(-0.28, -0.73, 0.28, -0.38), target=(0, -0.579), scale=0.49,
                          keep=[(-0.28, -0.73, 0.28, -0.54), (-0.085, -0.56, 0.085, -0.38)])],
            patches=[dict(box=(-0.28, -0.73, 0.0, -0.38), shift=(-0.18, 0)),
                     dict(box=(0.0, -0.73, 0.28, -0.38), shift=(0.18, 0)),
                     dict(box=(-0.1, -0.73, 0.1, -0.38), shift=(-0.33, 0))],
            erase=[dict(box=(-0.40, -0.445, 0.40, -0.30), soft='lrb')]),
 's9': dict(B={'T': 0.568}),
 's10': dict(B={'T': 0.624}),
 'm2': dict(),
 'm3': dict(B={'B': 0.6}, erase=[(0.40, -0.95, 0.95, -0.675), (0.675, -0.95, 0.95, -0.2)],
            sprites=[dict(box=(-0.88, -0.88, -0.5, -0.26), target=(-0.485, -0.579), scale=0.5,
                          keep=[(-0.88, -0.88, -0.5, -0.67), (-0.88, -0.68, -0.665, -0.26)]),
                     dict(box=(-0.8, 0.45, 0.8, 0.82), target=(0, 0.405), scale=0.47,
                          keep=[(-0.8, 0.565, 0.8, 0.82)])], round=0.17),
 'm4': dict(flip=True, B={'T': 0.585}, erase=[(-0.68, 0.45, -0.44, 0.68)],
            sprites=[dict(box=(-0.68, 0.45, -0.44, 0.68), target=(-0.50, 0.44), scale=0.55)]),
}


def soft_key(rgb):
    lum = rgb.min(axis=2).astype(np.float32)
    return np.clip((250 - lum) / 50.0, 0, 1)


def frame_geom(meta, st, S):
    """Where the cut frame sits over an avatar of side S: the frame hole (measured on the 0–1000
    raw image, `holes.json`) as a square aligned to 90 % of the avatar → (k, left, top, width)."""
    m = meta['frame']
    W = m['w']
    cx0, cy0 = m['crop']
    if st not in HOLES:
        # cut_set.py measures the hole of every frame it cuts (meta frame.hole, fractions of the
        # crop); `holes.json` is the one record fit_frame reads, so a new set is entered there.
        x, y, w, h = m['hole']
        measured = [round((cx0 + x * W) / 1.6, 3), round((cy0 + y * m['h']) / 1.6, 3),
                    round((cx0 + (x + w) * W) / 1.6, 3), round((cy0 + (y + h) * m['h']) / 1.6, 3)]
        raise SystemExit(f'{st}: no frame hole in holes.json; cut_set.py measured {measured} '
                         '(raw 0–1000 units): check it on the raw image and add it')
    x0, y0, x1, y1 = (v * 1.6 for v in HOLES[st])
    side = ((x1 - x0) + (y1 - y0)) / 2
    mx, my = (x0 + x1) / 2 - cx0, (y0 + y1) / 2 - cy0
    k = 0.90 * S / side
    left = S / 2 - mx * k
    tp = S / 2 - my * k
    return k, left, tp, W * k


def load_source(work, st, cfg):
    """→ (premultiplied float RGBA, to_px(X, Y) → (px, py)) in the source image."""
    if cfg.get('raw'):
        f = RAW / SETS[st] / 'frame-refit.webp'
        rgb = np.asarray(Image.open(f).convert('RGB'))
        al = soft_key(rgb)
        op = al > 0.45
        lab, n = ndimage.label(~op)
        border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        cand = [(sizes[i], i + 1) for i in range(n) if (i + 1) not in border]
        hole = lab == max(cand)[1]
        ys, xs = np.nonzero(hole)
        hx0, hx1, hy0, hy1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        sx, sy = (hx1 - hx0) / 0.9, (hy1 - hy0) / 0.9          # px per avatar unit
        cx, cy = (hx0 + hx1) / 2, (hy0 + hy1) / 2
        rgba = np.dstack([rgb.astype(np.float32) / 255 * al[..., None], al])
        info = dict(src=f'{SETS[st]}/{f.name}', hole_px=[int(hx0), int(hy0), int(hx1), int(hy1)])
        return rgba, (lambda X, Y: (cx + X * sx, cy + Y * sy)), info
    d = work / st
    S = 1000.0
    k, left, tp, dw = frame_geom(json.loads((d / 'meta.cut.json').read_text()), st, S)
    im = np.asarray(Image.open(d / 'frame.cut.png').convert('RGBA')).astype(np.float32) / 255
    s = dw / im.shape[1]
    rgba = np.dstack([im[..., :3] * im[..., 3:], im[..., 3]])
    return rgba, (lambda X, Y: (((X + 0.5) * S - left) / s, ((Y + 0.5) * S - tp) / s)), dict(src='frame.cut.png')


def sample(src, px, py):
    out = np.empty(px.shape + (4,), np.float32)
    for c in range(4):
        out[..., c] = ndimage.map_coordinates(src[..., c], [py, px], order=1, mode='constant', cval=0)
    return out


def grid(lo, hi, n):
    return lo + (np.arange(n) + 0.5) * (hi - lo) / n


def rect_px(to_px, box):
    (x0, y0), (x1, y1) = to_px(box[0], box[1]), to_px(box[2], box[3])
    return int(round(x0)), int(round(y0)), int(round(x1)), int(round(y1))


def bar_outer(src, to_px):
    """每边框条外沿 B：中段 70% 覆盖率第一次跌破 60% 的距离。"""
    ds = np.arange(0.46, 0.90, 0.004)
    t = np.linspace(-0.35, 0.35, 140)
    res = {}
    for side in 'TBLR':
        prev, seen = 0.46, False
        for d in ds:
            if side in 'TB':
                X, Y = t, np.full_like(t, -d if side == 'T' else d)
            else:
                X, Y = np.full_like(t, -d if side == 'L' else d), t
            px, py = to_px(X, Y)
            a = ndimage.map_coordinates(src[..., 3], [py, px], order=1, cval=0)
            cov = (a > 0.16).mean() >= 0.6
            if cov:
                seen, prev = True, d
            elif seen:
                break
        res[side] = round(float(prev) + 0.004, 4)
    return res


def axis_map(c, Bneg, Bpos):
    a = np.abs(c)
    B = np.where(c < 0, Bneg, Bpos)
    m = np.where(a <= A_ID, a,
                 np.where(a <= T_BAR, A_ID + (a - A_ID) * (B - A_ID) / (T_BAR - A_ID),
                          B + (a - T_BAR) * 0.012 / (E - T_BAR)))
    return np.sign(c) * m


ERASE_SIDES = set('tlrb')


def erase_rects(st, cfg, to_px, W0, H0):
    """读 FIT[st]['erase']，返回 source 像素矩形与渐变边 (x0, y0, x1, y1, soft)。

    每项是元组 box＝硬抹（box 外侧本来是空的才用），或 dict(box=…, soft='lrb…')＝列出的边按补框条同一
    feather 渐变（box 边穿过要保留的晕染/飞白时用，免得切出直边）。配置写错（多余键、未知边字母、
    box 完全落在 source 外）直接失败并报出套名，不静默跳过。
    """
    rects = []
    for i, e in enumerate(cfg.get('erase', [])):
        if isinstance(e, dict):
            if set(e) != {'box', 'soft'}:
                raise ValueError(f"{st}: erase[{i}] dict needs exactly keys 'box' and 'soft', got {sorted(e)}")
            box, soft = e['box'], e['soft']
            bad = set(soft) - ERASE_SIDES
            if not soft or bad:
                raise ValueError(f"{st}: erase[{i}] soft={soft!r} must be a non-empty subset of 'tlrb'")
        else:
            box, soft = e, ''
        if len(box) != 4:
            raise ValueError(f'{st}: erase[{i}] box {box} must be (x0, y0, x1, y1)')
        x0, y0, x1, y1 = rect_px(to_px, box)
        if x1 <= max(x0, 0) or y1 <= max(y0, 0) or x0 >= W0 or y0 >= H0:
            raise ValueError(f'{st}: erase[{i}] box {box} lies outside the {W0}x{H0} source')
        rects.append((x0, y0, x1, y1, soft))
    return rects


def erase_weight(h, w, soft, feather):
    """抹除强度 (h, w, 1)：box 内为 1，soft 列出的边在 feather 像素内从 0 渐变到 1。"""
    def ramp(n, lo, hi):
        r = np.ones(n, np.float32)
        if lo:
            r = np.minimum(r, np.clip((np.arange(n) + 1) / feather, 0, 1))
        if hi:
            r = np.minimum(r, np.clip((n - np.arange(n)) / feather, 0, 1))
        return r
    wy = ramp(h, 't' in soft, 'b' in soft)
    wx = ramp(w, 'l' in soft, 'r' in soft)
    return (wy[:, None] * wx[None, :])[..., None]


def lowest_over_head(st, out, c):
    """框在居中头顶一带（|x| ≤ HEAD_HALF_WIDTH、头像上半）最低的可见点 y（上框条总在这一带里）。"""
    band = out[np.ix_(c < 0, np.abs(c) <= HEAD_HALF_WIDTH)][..., 3] > 0.16
    rows = np.nonzero(band.any(axis=1))[0]
    if rows.size == 0:
        raise ValueError(f'{st}: no frame pixels over the head (|x| ≤ {HEAD_HALF_WIDTH}, upper half); '
                         'the top bar is missing, check the fit config')
    return float(c[c < 0][rows.max()])


def fit(work, st):
    cfg = FIT[st]
    d = work / st
    if not (d / 'frame.cut.png').exists():
        shutil.copy(d / 'frame.png', d / 'frame.cut.png')
        shutil.copy(d / 'meta.json', d / 'meta.cut.json')
    src, to_px, info = load_source(work, st, cfg)
    orig = src.copy()
    feather = 22
    H0, W0 = src.shape[:2]

    def crop(img, x0, y0, w, h):
        out = np.zeros((h, w, 4), np.float32)
        sx0, sy0, sx1, sy1 = max(x0, 0), max(y0, 0), min(x0 + w, W0), min(y0 + h, H0)
        if sx1 > sx0 and sy1 > sy0:
            out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = img[sy0:sy1, sx0:sx1]
        return out

    for p in cfg.get('patches', []):
        x0, y0, x1, y1 = rect_px(to_px, p['box'])
        w, h = x1 - x0, y1 - y0
        if p.get('flipy'):
            # 上下镜像：取 box 关于 y=0 对称的那块（对边框条）上下翻
            mx0, my0 = to_px(p['box'][0], -p['box'][3])
            piece = crop(orig, int(round(mx0)), int(round(my0)), w, h)[::-1]
        elif p.get('flipx'):
            # 镜像：取 box 关于 x=0 对称的那块（再按 shift 的 y 分量平移）左右翻
            mx0, my0 = to_px(-p['box'][2], p['box'][1] + p['shift'][1])
            piece = crop(orig, int(round(mx0)), int(round(my0)), w, h)[:, ::-1]
        else:
            dx, dy = to_px(p['box'][0] + p['shift'][0], p['box'][1] + p['shift'][1])
            piece = crop(orig, int(round(dx)), int(round(dy)), w, h)
        wy = np.clip(np.minimum(np.arange(h) + 1, h - np.arange(h)) / feather, 0, 1)
        wx = np.clip(np.minimum(np.arange(w) + 1, w - np.arange(w)) / feather, 0, 1)
        wgt = (wy[:, None] * wx[None, :])[..., None]
        cur = crop(src, x0, y0, w, h)
        new = cur * (1 - wgt) + piece * wgt
        sx0, sy0, sx1, sy1 = max(x0, 0), max(y0, 0), min(x1, W0), min(y1, H0)
        src[sy0:sy1, sx0:sx1] = new[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0]
    for x0, y0, x1, y1, soft in erase_rects(st, cfg, to_px, W0, H0):
        keep = 1 - erase_weight(y1 - y0, x1 - x0, soft, feather)
        sx0, sy0, sx1, sy1 = max(x0, 0), max(y0, 0), min(x1, W0), min(y1, H0)
        src[sy0:sy1, sx0:sx1] *= keep[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0]
    B = {**bar_outer(src, to_px), **cfg.get('B', {})}
    c = grid(-E, E, N)
    X = np.broadcast_to(c[None, :], (N, N))
    Y = np.broadcast_to(c[:, None], (N, N))
    Xs = axis_map(X, B['L'], B['R'])
    Ys = axis_map(Y, B['T'], B['B'])
    px, py = to_px(Xs, Ys)
    out = sample(src, px, py)
    if cfg.get('round'):
        # 框条外轮廓裁成圆角方形（外半边 0.58、圆角半径 r）：原图角上的杂物（珊瑚残枝、幕杆端头）不再被盒子边切出直角
        r = cfg['round']
        qx, qy = np.maximum(np.abs(X) - (E - r), 0), np.maximum(np.abs(Y) - (E - r), 0)
        dist = np.sqrt(qx ** 2 + qy ** 2) - r
        out *= np.clip(-dist / 0.004, 0, 1)[..., None]
    for sp in cfg.get('sprites', []):
        bx0, by0, bx1, by1 = sp['box']
        s = sp['scale']
        tx, ty = sp['target']
        w, h = (bx1 - bx0) * s, (by1 - by0) * s
        ox0, oy0 = tx - w / 2, ty
        # 输出像素范围
        i0, i1 = np.searchsorted(c, oy0), np.searchsorted(c, oy0 + h)
        j0, j1 = np.searchsorted(c, ox0), np.searchsorted(c, ox0 + w)
        yy, xx = np.meshgrid(c[i0:i1], c[j0:j1], indexing='ij')
        u = (xx - ox0) / s
        if sp.get('flipx'):
            u = (bx1 - bx0) - u
        sx, sy = to_px(bx0 + u, by0 + (yy - oy0) / s)
        piece = sample(orig, sx, sy)
        if sp.get('keep'):
            # 只保留装饰本体：source 坐标里的若干矩形（并集，边缘 0.012 羽化），把顺带框进来的框条去掉
            Xs_, Ys_ = bx0 + u, by0 + (yy - oy0) / s
            m = np.zeros(Xs_.shape, np.float32)
            for kx0, ky0, kx1, ky1 in sp['keep']:
                f = 0.012
                mk = (np.clip((Xs_ - kx0) / f, 0, 1) * np.clip((kx1 - Xs_) / f, 0, 1)
                      * np.clip((Ys_ - ky0) / f, 0, 1) * np.clip((ky1 - Ys_) / f, 0, 1))
                m = np.maximum(m, mk)
            piece = piece * m[..., None]
        reg = out[i0:i1, j0:j1]
        out[i0:i1, j0:j1] = piece + reg * (1 - piece[..., 3:])
    if cfg.get('flip'):
        out = out[:, ::-1]
    lowest = lowest_over_head(st, out, c)
    if lowest > HEAD_TOP - HEAD_CLEARANCE:
        raise ValueError(f'{st}: frame reaches y={lowest:+.3f} over the head (|x| ≤ {HEAD_HALF_WIDTH}); '
                         f'it must stay above {HEAD_TOP - HEAD_CLEARANCE:+.3f} (avatar top {HEAD_TOP:+.3f} '
                         f'minus {HEAD_CLEARANCE:.3f} clearance)')
    info['lowest_over_head'] = round(lowest, 4)
    al = np.clip(out[..., 3], 0, 1)
    rgb = np.where(al[..., None] > 1e-4, out[..., :3] / np.maximum(al[..., None], 1e-4), 0)
    img = Image.fromarray(np.dstack([np.clip(rgb, 0, 1) * 255, al * 255]).astype(np.uint8), 'RGBA')
    img = img.resize((700, 700), Image.LANCZOS)
    img.save(d / 'frame.png', optimize=True)
    meta = json.loads((d / 'meta.cut.json').read_text())
    meta['frame'] = dict(fit=True, w=700, h=700, box=LIMIT, bar_outer_src=B, cfg=cfg, **info)
    (d / 'meta.json').write_text(json.dumps(meta, indent=1, ensure_ascii=False))
    print(st, 'B', B, 'lowest_over_head', info['lowest_over_head'])


def preview_source(work, st, out):
    """把 source 原样画进头像坐标（±0.85，0.1 网格），用来定 sprite/patch 的框选坐标。"""
    from PIL import ImageDraw
    src, to_px, _ = load_source(work, st, FIT[st])
    n = 600
    c = grid(-0.85, 0.85, n)
    X, Y = np.meshgrid(c, c)
    px, py = to_px(X, Y)
    o = sample(src, px, py)
    al = o[..., 3:]
    rgb = o[..., :3] + (1 - al)
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for v in range(-8, 9):
        q = (v * 0.1 + 0.85) / 1.7 * n
        d.line([(q, 0), (q, n)], fill=(180, 180, 255)); d.line([(0, q), (n, q)], fill=(180, 180, 255))
        d.text((q + 2, 2), f'{v/10:.1f}', fill=(0, 0, 200)); d.text((2, q + 2), f'{v/10:.1f}', fill=(0, 0, 200))
    b0, b1 = (-0.58 + 0.85) / 1.7 * n, (0.58 + 0.85) / 1.7 * n
    d.rectangle([b0, b0, b1, b1], outline=(255, 0, 0))
    im.save(out)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    if sys.argv[1] == '--src':  # --src <work> <set> <out.png>
        preview_source(Path(sys.argv[2]), sys.argv[3], sys.argv[4])
        sys.exit()
    for st in sys.argv[2:]:
        fit(Path(sys.argv[1]), st)
