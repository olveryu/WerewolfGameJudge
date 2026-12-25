"""Export archived illustration originals as lossy WebP widths, or verify committed exports.

One implementation for every illustration set the web client ships at several widths
(`scripts/home-hero/export.py`, `scripts/game-box/export.py`). A set names its archive, output
folder, original size, widths and qualities; each original `<raw_dir>/<id>.webp` becomes
`<out_dir>/<id>-<width>.webp`. Resampling is Lanczos.

A set may `prepare` each original before export (the game boxes print their titles and spines):
the prepared picture keeps its alpha and its own proportions, and the set's `manifest` records each
prepared picture's size, for the page to lay the picture out before it loads.

With `--verify` nothing is written: the run fails when a committed file differs from its export.
"""

import io
import json
import sys
from collections.abc import Callable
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
    # Originals of another size than `size`, by id.
    sizes: dict[str, tuple[int, int]] = field(default_factory=dict)
    # Turns an original into the picture exported (RGBA kept); `None` exports the original as RGB.
    prepare: Callable[[Image.Image], Image.Image] | None = None
    # A JSON file `{id: [width, height]}` of the prepared pictures (`prepare` sets only).
    manifest: Path | None = None


def encode(picture: Image.Image, width: int, quality: int) -> bytes:
    height = round(width * picture.height / picture.width)
    resized = picture if width == picture.width else picture.resize((width, height), Image.LANCZOS)
    buffer = io.BytesIO()
    resized.save(buffer, 'WEBP', quality=quality, method=4)
    return buffer.getvalue()


def emit(target: Path, data: bytes, verify: bool, mismatches: list[str], note: str = '') -> None:
    """Write one export, or record a missing or stale file without overwriting it."""
    if verify:
        if not target.exists() or target.read_bytes() != data:
            mismatches.append(str(target.relative_to(ROOT)))
        return
    target.write_bytes(data)
    print(f'{target.relative_to(ROOT)} {len(data)} bytes{note}')


def run(webp_set: WebpSet, argv: list[str]) -> int:
    verify = '--verify' in argv
    if (webp_set.manifest is None) != (webp_set.prepare is None):
        raise SystemExit('a set has a manifest exactly when it prepares its originals')
    webp_set.out_dir.mkdir(parents=True, exist_ok=True)
    mismatches: list[str] = []
    originals = sorted(webp_set.raw_dir.glob('*.webp'))
    if not originals:
        raise SystemExit(f'no originals in {webp_set.raw_dir.relative_to(ROOT)}')
    manifest: dict[str, list[int]] = {}
    for original in originals:
        picture_id = original.stem
        picture = Image.open(original)
        expected = webp_set.sizes.get(picture_id, webp_set.size)
        if picture.size != expected:
            raise SystemExit(f'{picture_id}: expected {expected}, got {picture.size}')
        if webp_set.prepare is None:
            picture = picture.convert('RGB')
        else:
            picture = webp_set.prepare(picture)
            manifest[picture_id] = [picture.width, picture.height]
        upscaled = [width for width in webp_set.widths if width > picture.width]
        if upscaled:
            raise SystemExit(f'{picture_id}: {picture.width}px wide, asked for {upscaled}')
        quality = webp_set.quality.get(picture_id, webp_set.default_quality)
        for width in webp_set.widths:
            target = webp_set.out_dir / f'{picture_id}-{width}.webp'
            emit(target, encode(picture, width, quality), verify, mismatches, f' (q{quality})')
    if webp_set.manifest is not None:
        # One `"id": [width, height]` line each: the layout Prettier gives the file.
        lines = [f'  {json.dumps(key)}: {json.dumps(manifest[key])}' for key in sorted(manifest)]
        data = ('{\n' + ',\n'.join(lines) + '\n}\n').encode()
        emit(webp_set.manifest, data, verify, mismatches)
    if mismatches:
        print('differs from its export:\n  ' + '\n  '.join(mismatches), file=sys.stderr)
        return 1
    return 0
