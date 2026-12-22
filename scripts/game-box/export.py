#!/usr/bin/env python3
"""Export the game picker's box pictures from their archived renders.

Each render (`assets/game-box/raw/<id>.webp`, lossless: a game's box by its game type, `main` and
`mini` the entry page's two boxes) is cut off its white studio background (`cutout.py`) and becomes
two lossy WebP widths with alpha in `packages/web/src/assets/game-box/<id>-<width>.webp`, plus each
cut picture's size in `packages/web/src/assets/game-box/sizes.json`, all read by
`packages/web/src/features/navigation/model/gameBoxArt.ts`. The export itself is
`scripts/lib/webp_export.py`.

    python3 scripts/game-box/export.py            # write every width of every picture
    python3 scripts/game-box/export.py --verify   # fail if a committed file differs
"""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'lib'))
sys.path.insert(0, str(HERE))

from cutout import cut_box  # noqa: E402
from webp_export import ROOT, WebpSet, run  # noqa: E402

OUT = ROOT / 'packages/web/src/assets/game-box'

GAME_BOX = WebpSet(
    raw_dir=ROOT / 'assets/game-box/raw',
    out_dir=OUT,
    # Upright boxes are rendered 4:5; the werewolf box, the main games' wide first box, 3:2.
    size=(1024, 1280),
    sizes={'werewolf': (1536, 1024)},
    # Every cut box is wider than 880px. 440 serves a box up to 146 CSS px wide at 3x (a mini
    # games' box at 390px), 880 the larger ones.
    widths=(440, 880),
    default_quality=82,
    prepare=cut_box,
    manifest=OUT / 'sizes.json',
)

if __name__ == '__main__':
    sys.exit(run(GAME_BOX, sys.argv[1:]))
