"""Export archived illustration originals as lossy WebP widths, or verify committed exports.

One implementation for every illustration set the web client ships at several widths
(`scripts/home-hero/export.py`, `scripts/game-picker-entry/export.py`). A set names its archive,
output folder, original size, widths and qualities; each original `<raw_dir>/<id>.webp` becomes
`<out_dir>/<id>-<width>.webp`. Resampling is Lanczos.

With `--verify` nothing is written: the run fails when a committed file differs from its export.
"""

import io
import sys
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class WebpSet:
    raw_dir: Path
    out_dir: Path
    size: tuple[int, int]
    widths: tuple[int, ...]
    default_quality: int
    quality: dict[str, int] = field(default_factory=dict)


def encode(picture: Image.Image, size: tuple[int, int], width: int, quality: int) -> bytes:
    height = width * size[1] // size[0]
    resized = picture if width == size[0] else picture.resize((width, height), Image.LANCZOS)
    buffer = io.BytesIO()
    resized.save(buffer, 'WEBP', quality=quality, method=4)
    return buffer.getvalue()


def run(webp_set: WebpSet, argv: list[str]) -> int:
    verify = '--verify' in argv
    webp_set.out_dir.mkdir(parents=True, exist_ok=True)
    mismatches: list[str] = []
    originals = sorted(webp_set.raw_dir.glob('*.webp'))
    if not originals:
        raise SystemExit(f'no originals in {webp_set.raw_dir.relative_to(ROOT)}')
    for original in originals:
        picture_id = original.stem
        picture = Image.open(original).convert('RGB')
        if picture.size != webp_set.size:
            raise SystemExit(f'{picture_id}: expected {webp_set.size}, got {picture.size}')
        quality = webp_set.quality.get(picture_id, webp_set.default_quality)
        for width in webp_set.widths:
            target = webp_set.out_dir / f'{picture_id}-{width}.webp'
            data = encode(picture, webp_set.size, width, quality)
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
