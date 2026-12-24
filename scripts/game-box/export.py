#!/usr/bin/env python3
"""Print boxes, guide panoramas and square details from assets/game-box/covers.

    python3 scripts/game-box/export.py            # write every width of every picture
    python3 scripts/game-box/export.py --verify   # fail if a committed file differs
"""

import sys
from pathlib import Path

from PIL import Image, ImageOps

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'lib'))
sys.path.insert(0, str(HERE))

from paper_box import PRINTS, paper_box  # noqa: E402
from panorama import panorama  # noqa: E402
from webp_export import ROOT, WebpSet, emit, encode, run  # noqa: E402

OUT = ROOT / 'packages/web/src/assets/game-box'
ILLUSTRATIONS = OUT.with_name('game-art')

GAME_BOX = WebpSet(
    raw_dir=ROOT / 'assets/game-box/covers',
    out_dir=OUT,
    # Upright boxes are rendered 4:5; the werewolf box, the main games' wide first box, 3:2.
    size=(1024, 1280),
    sizes={'werewolf': (1536, 1024)},
    # Every box is wider than 880px. 440 serves a box up to 146 CSS px wide at 3x (a mini
    # games' box at 390px), 880 the larger ones.
    widths=(440, 880),
    default_quality=82,
    prepare=paper_box,
    manifest=OUT / 'sizes.json',
)

def export_illustrations(verify: bool) -> int:
    """Shelf categories have no rooms or guides, only games need the two flat formats."""
    if not verify:
        ILLUSTRATIONS.mkdir(parents=True, exist_ok=True)
    mismatches = []
    for game in sorted(PRINTS.keys() - {'main', 'mini'}):
        with Image.open(GAME_BOX.raw_dir / f'{game}.webp') as source:
            art = source.convert('RGB')
        square = ImageOps.fit(art, (256, 256), Image.LANCZOS, centering=(.1, .48))
        banner = panorama(art)
        emit(ILLUSTRATIONS / f'{game}-square.webp', encode(square, 256, 85), verify, mismatches)
        emit(ILLUSTRATIONS / f'{game}.webp', encode(banner, 960, 85), verify, mismatches)
    if mismatches:
        print('differs from its export:\n  ' + '\n  '.join(mismatches), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    covers = {path.stem for path in GAME_BOX.raw_dir.glob('*.webp')}
    if covers != PRINTS.keys():
        sys.exit(f'Unmatched covers: {sorted(covers - PRINTS.keys())}; '
                 f'missing covers: {sorted(PRINTS.keys() - covers)}')
    sys.exit(run(GAME_BOX, sys.argv[1:]) or export_illustrations('--verify' in sys.argv[1:]))
