"""Ink mythic sets: the set keys of the design (`mythic-six/design.md`) and where their files live."""
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
# The archived generations each set is cut from (see prompts.md).
RAW = REPO / 'assets' / 'mythic' / 'raw'
# The shipped WebPs.
OUT = REPO / 'packages' / 'web' / 'src' / 'assets' / 'mythic'

# Set key → avatar id (the folder name; a set is named after its avatar). s1–s10 are the new
# sets, m1–m4 the four earlier mythic sets redrawn in ink.
SETS = {
    's1': 'moonWolfSire', 's2': 'soulFerrier', 's3': 'duatJudge', 's4': 'candleMoth',
    's5': 'puppetMaster', 's6': 'belltowerWarden', 's7': 'plagueDoctor', 's8': 'antlerKing',
    's9': 'auroraWayfarer', 's10': 'emberforgedSmith',
    'm1': 'nightSovereign', 'm2': 'fateWeaver', 'm3': 'tidePriestess', 'm4': 'inkImmortal',
}

# Empty band above the highest point of every mythic avatar, as a share of the avatar side:
# `cut_avatar.py` frames each avatar to it and `fit_frame.py` keeps frame ornaments clear of it.
AVATAR_TOP_MARGIN = 0.12

# Sets whose entrance opens the ink shadow at the seam like a pair of doors (`eclipse: 'doors'` in
# `packages/web/src/scene/inkCollection.ts`): `export.py` ships their shadow as the halves
# `eclipseLeft` / `eclipseRight` instead of one `eclipse`.
DOOR_ECLIPSE = frozenset({'s10'})
