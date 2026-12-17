#!/usr/bin/env python3
"""Export the game picker's entry-box illustrations from their archived originals.

Each original (`assets/game-picker-entry/raw/<id>.webp`, 1088x1280, lossless) becomes two lossy
WebP widths in `packages/web/src/assets/game-picker-entry/<id>-<width>.webp`, read by
`packages/web/src/features/navigation/model/gamePicker.ts`. The export itself is
`scripts/lib/webp_export.py`.

    python3 scripts/game-picker-entry/export.py            # write every width of every picture
    python3 scripts/game-picker-entry/export.py --verify   # fail if a committed file differs
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'lib'))

from webp_export import ROOT, WebpSet, run  # noqa: E402

GAME_PICKER_ENTRY = WebpSet(
    raw_dir=ROOT / 'assets/game-picker-entry/raw',
    out_dir=ROOT / 'packages/web/src/assets/game-picker-entry',
    size=(1088, 1280),
    widths=(640, 1088),
    default_quality=82,
    # Heavier than the Home hero pictures' average at their smallest width: brought down to it.
    quality={'mini': 78},
)

if __name__ == '__main__':
    sys.exit(run(GAME_PICKER_ENTRY, sys.argv[1:]))
