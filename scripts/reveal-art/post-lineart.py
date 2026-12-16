"""Ink line art -> reveal alpha mask (packages/web/src/assets/reveal/lineart/<game>/<id>.webp).

Input: a generated line-art image (raw, any size). Output: 864x1536 (9:16 cover crop) lossless
WebP whose alpha channel is the ink coverage, quantized to 16 levels; RGB is black and unused.
CSS colours it with `mask-image` over the reveal ink token, so the image carries no colour.

alpha = 255 - gray is the same mapping as ink-over-paper compositing, so the on-screen result
equals the duotone previews the user approved.

Usage: python3 post-lineart.py <src> <dst.webp>
"""
import sys

from PIL import Image, ImageEnhance, ImageOps

# Also stated as LINEART_SIZE in packages/web/src/__tests__/revealArtCoverage.contract.test.ts,
# which rejects line art at any other size; change both together.
SIZE = (864, 1536)
CONTRAST = 1.15
LEVELS = 16


def main(src: str, dst: str) -> None:
    image = ImageOps.fit(Image.open(src).convert('RGB'), SIZE, Image.LANCZOS)
    gray = ImageEnhance.Contrast(ImageOps.grayscale(image)).enhance(CONTRAST)
    step = 255 / (LEVELS - 1)
    alpha = gray.point(lambda v: round(round((255 - v) / step) * step))
    out = Image.new('RGBA', SIZE, (0, 0, 0, 0))
    out.putalpha(alpha)
    out.save(dst, lossless=True, method=6)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
