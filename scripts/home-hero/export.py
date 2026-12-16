#!/usr/bin/env python3
"""Export the Home hero illustrations from their archived originals.

Each original (`assets/home-hero/raw/<id>.webp`, 1920x1280, lossless) becomes three lossy WebP
widths in `packages/web/src/assets/home-hero/<id>-<width>.webp`, read by
`packages/web/src/features/home/model/homeHero.ts`, which holds the one list of pictures; this
script exports every original in the archive, so a picture is added by archiving its original and
naming it in that list. Resampling is Lanczos; quality is
`DEFAULT_QUALITY` except where `QUALITY` lowers it for the heaviest pictures.

    python3 scripts/home-hero/export.py            # write every width of every picture
    python3 scripts/home-hero/export.py --verify   # fail if a committed file differs
"""

import io
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / 'assets/home-hero/raw'
OUT_DIR = ROOT / 'packages/web/src/assets/home-hero'
WIDTHS = (960, 1440, 1920)
SIZE = (1920, 1280)
DEFAULT_QUALITY = 82
# The three heaviest pictures at the default quality, brought to the set's average weight.
QUALITY = {'r04': 78, 'r05': 78, 'r07': 78}


def encode(picture: Image.Image, width: int, quality: int) -> bytes:
    height = width * SIZE[1] // SIZE[0]
    resized = picture if width == SIZE[0] else picture.resize((width, height), Image.LANCZOS)
    buffer = io.BytesIO()
    resized.save(buffer, 'WEBP', quality=quality, method=4)
    return buffer.getvalue()


def main() -> int:
    verify = '--verify' in sys.argv[1:]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    mismatches: list[str] = []
    originals = sorted(RAW_DIR.glob('*.webp'))
    if not originals:
        raise SystemExit(f'no originals in {RAW_DIR.relative_to(ROOT)}')
    for original in originals:
        picture_id = original.stem
        picture = Image.open(original).convert('RGB')
        if picture.size != SIZE:
            raise SystemExit(f'{picture_id}: expected {SIZE}, got {picture.size}')
        quality = QUALITY.get(picture_id, DEFAULT_QUALITY)
        for width in WIDTHS:
            target = OUT_DIR / f'{picture_id}-{width}.webp'
            data = encode(picture, width, quality)
            if verify:
                if not target.exists() or target.read_bytes() != data:
                    mismatches.append(str(target.relative_to(ROOT)))
            else:
                target.write_bytes(data)
                print(f'{target.relative_to(ROOT)} {len(data)} bytes (q{quality})')
    if mismatches:
        print('differs from its export:\n  ' + '\n  '.join(mismatches), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
