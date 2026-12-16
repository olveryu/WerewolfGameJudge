"""White-background keying shared by the ink cut-out scripts (generations are on pure white)."""
import numpy as np
from PIL import Image
from rembg import remove
from scipy import ndimage

# Model cut (`model_cut`): near-white pixels in a band along the cut edge, this share of the image
# side wide (6 px on a 512 px avatar), are background the model kept; inside the figure they are
# highlights and stay.
EDGE_BAND = 6 / 512
NEAR_WHITE = 235


def model_cut(image: Image.Image, session) -> np.ndarray:
    """Cut a figure off its white background with a rembg session (`new_session('u2netp')`): the
    model tells figure from paper, so white fur and paper enclosed by the line art are judged by
    content, not brightness. Returns the RGBA array at the image's size."""
    rgba = np.asarray(remove(image.convert('RGB'), session=session).convert('RGBA')).copy()
    alpha = rgba[..., 3] > 0
    band_px = max(1, round(max(image.size) * EDGE_BAND))
    band = alpha & ~ndimage.binary_erosion(alpha, iterations=band_px)
    white = rgba[..., :3].min(axis=2) >= NEAR_WHITE
    rgba[band & white, 3] = 0
    return rgba


def soft(a: np.ndarray) -> np.ndarray:
    """Whiteness key: brightness 250 → 200 ramps alpha 0 → 1 (keeps washes and paper grain)."""
    lum = a[..., :3].min(axis=2).astype(np.float32)
    return np.clip((250 - lum) / 50.0, 0, 1)


def flood(a: np.ndarray) -> np.ndarray:
    """Opaque everywhere except the near-white region connected to the image border, so white fur
    and highlights inside the figure stay; a 3 px band along the cut falls back to the soft key."""
    s = soft(a)
    lab, _ = ndimage.label(a.min(axis=2) > 232)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = ndimage.binary_erosion(np.isin(lab, list(border)), iterations=1)
    alpha = np.where(bg, 0.0, 1.0)
    band = ndimage.binary_dilation(bg, iterations=3) & ~bg
    return np.where(band, np.maximum(s, 0.35), alpha)


def key_enclosed_white(a: np.ndarray, alpha: np.ndarray, min_fraction: float) -> np.ndarray:
    """Also soft-key near-white regions the border flood cannot reach (background showing through
    gaps the line art closes), when larger than `min_fraction` of the image; smaller ones are
    highlights and stay."""
    lab, n = ndimage.label(a.min(axis=2) > 225)
    if n == 0:
        return alpha
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    big = np.isin(lab, [i + 1 for i in range(n) if sizes[i] > a.shape[0] * a.shape[1] * min_fraction])
    return np.where(big, np.minimum(alpha, soft(a)), alpha)
