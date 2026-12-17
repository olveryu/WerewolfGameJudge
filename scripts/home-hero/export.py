#!/usr/bin/env python3
"""Export the Home hero illustrations from their archived originals.

Each original (`assets/home-hero/raw/<id>.webp`, 1920x1280, lossless) becomes three lossy WebP
widths in `packages/web/src/assets/home-hero/<id>-<width>.webp`, read by
`packages/web/src/features/home/model/homeHero.ts`, which holds the one list of pictures; this
script exports every original in the archive, so a picture is added by archiving its original and
naming it in that list. Quality is the set's default except where `quality` lowers it for the
heaviest pictures. The export itself is `scripts/lib/webp_export.py`.

    python3 scripts/home-hero/export.py            # write every width of every picture
    python3 scripts/home-hero/export.py --verify   # fail if a committed file differs
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'lib'))

from webp_export import ROOT, WebpSet, run  # noqa: E402

HOME_HERO = WebpSet(
    raw_dir=ROOT / 'assets/home-hero/raw',
    out_dir=ROOT / 'packages/web/src/assets/home-hero',
    size=(1920, 1280),
    widths=(960, 1440, 1920),
    default_quality=82,
    # The three heaviest pictures at the default quality, brought to the set's average weight.
    quality={'r04': 78, 'r05': 78, 'r07': 78},
)

if __name__ == '__main__':
    sys.exit(run(HOME_HERO, sys.argv[1:]))
