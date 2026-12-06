"""White-background keying shared by the ink cut-out scripts (generations are on pure white)."""
import numpy as np
from scipy import ndimage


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
