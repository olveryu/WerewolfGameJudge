"""Cut a rendered board-game box off its white studio background (`scripts/game-box/README.md`).

A box shot is a packshot on seamless white: the box, its soft contact shadow on the floor, and the
pale floor itself, which the box's colours bleed onto. The cut keeps the box whole and opaque and
the shadow as translucent black, so the box stands on any surface:

1. Background: the near-white, nearly neutral pixels connected to the image border.
2. The box: the largest region that is not background. Its outline is the convex hull of its
   own pixels, the pale near-neutral floor tint excluded, so a light cover (a sky, a lake, a cream
   paper) never leaks into the background and the floor never widens the box. A box seen in 3/4
   view is convex, so the hull is its silhouette; it is drawn 4× supersampled for an antialiased
   edge and is fully opaque.
3. Outside the box, darkness becomes the shadow's alpha (black, at most 50%).
4. The crop is normalised: the box's own bounding box, with the shadow kept only within
   `SHADOW_MARGIN` of the box's width to its left (fading out at that edge) and nothing to its
   right. Every exported picture is the box plus the same share of shadow, so boxes laid out at the
   same width stand at the same size whatever shadow their render cast.
"""

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import ConvexHull

# Background: brighter than this luma and less saturated than this (max - min channel), or almost
# white at any saturation up to `WHITE_SATURATION`.
BACKGROUND_LUMA = 95
BACKGROUND_SATURATION = 14
WHITE_LUMA = 238
WHITE_SATURATION = 40
# The floor tint left inside the box's region (its colour bled onto the white floor): pale and
# nearly neutral, excluded from the hull's support.
FLOOR_LUMA = 120
FLOOR_SATURATION = 45
SUPERSAMPLE = 4
# Shadow: alpha rises from 0 at this luma toward black, scaled, capped.
SHADOW_WHITE = 232
SHADOW_GAIN = 1.6
SHADOW_MAX = 0.5
# The shadow kept to the box's left, as a share of the box's width, and the share of that margin
# over which it fades out.
SHADOW_MARGIN = 0.05
SHADOW_FADE = 0.5


def _luma_saturation(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    luma = rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114
    return luma, rgb.max(axis=2) - rgb.min(axis=2)


def _box_region(luma: np.ndarray, saturation: np.ndarray) -> np.ndarray:
    candidate = ((saturation < BACKGROUND_SATURATION) & (luma > BACKGROUND_LUMA)) | (
        (luma > WHITE_LUMA) & (saturation < WHITE_SATURATION)
    )
    labels, _ = ndimage.label(candidate)
    border = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    background = np.isin(labels, border[border != 0])
    objects, count = ndimage.label(~background)
    if count == 0:
        raise ValueError('no box: the whole picture reads as background')
    sizes = ndimage.sum(np.ones_like(objects), objects, range(1, count + 1))
    return objects == 1 + int(np.argmax(sizes))


def _hull_coverage(support: np.ndarray) -> np.ndarray:
    ys, xs = np.nonzero(support)
    if len(xs) < 3:
        raise ValueError('no box: too few box pixels for an outline')
    points = np.stack([xs, ys], axis=1)
    hull = points[ConvexHull(points).vertices]
    height, width = support.shape
    mask = Image.new('L', (width * SUPERSAMPLE, height * SUPERSAMPLE), 0)
    ImageDraw.Draw(mask).polygon(
        [((x + 0.5) * SUPERSAMPLE, (y + 0.5) * SUPERSAMPLE) for x, y in hull], fill=255
    )
    return np.asarray(mask.resize((width, height), Image.LANCZOS)).astype(np.float64) / 255


def cut_box(picture: Image.Image) -> Image.Image:
    """The box of a studio box shot, opaque, with its shadow as translucent black (RGBA)."""
    rgb = np.asarray(picture.convert('RGB')).astype(np.float64)
    luma, saturation = _luma_saturation(rgb)
    region = _box_region(luma, saturation)
    support = region & ~((luma > FLOOR_LUMA) & (saturation < FLOOR_SATURATION))
    coverage = _hull_coverage(support)
    shadow = np.clip((SHADOW_WHITE - luma) / SHADOW_WHITE * SHADOW_GAIN, 0, SHADOW_MAX)
    alpha = coverage + (1 - coverage) * shadow

    # The box's bounding box (its opaque pixels), then the shadow margin to its left.
    ys, xs = np.nonzero(coverage >= 1)
    left, top, right, bottom = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    margin = round((right - left) * SHADOW_MARGIN)
    start = max(0, left - margin)
    fade = max(1, round(margin * SHADOW_FADE))
    columns = np.arange(alpha.shape[1], dtype=np.float64)
    fade_in = np.clip((columns - start) / fade, 0, 1)
    alpha = np.where(coverage >= 1, alpha, alpha * fade_in[None, :])

    color = rgb * (coverage / np.maximum(alpha, 1e-6))[..., None]
    out = np.dstack([np.clip(color, 0, 255), alpha * 255]).round().astype(np.uint8)
    # The shadow under the box's bottom edge stays: down to the picture's last row with any.
    below = np.nonzero((alpha[bottom:, left:right] * 255).round() > 8)[0]
    end = bottom + (below.max() + 1 if len(below) else 0)
    return Image.fromarray(out, 'RGBA').crop((start, top, right, end))
