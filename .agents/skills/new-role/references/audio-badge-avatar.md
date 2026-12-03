# Audio, badge, and avatar registration — verified surfaces only

## Narration text and voice parameters

Source: `scripts/generate_audio_edge_tts.py`.

- Canonical voice parameters (single source for all narration):
  voice `zh-CN-YunjianNeural`, pitch `-20Hz`, rate `-20%`,
  volume `+100%`, post-processing boost `10` dB (`DEFAULT_VOICE` /
  `DEFAULT_PITCH` / `DEFAULT_RATE` / `DEFAULT_VOLUME` /
  `DEFAULT_BOOST_DB` in the script).
- Narration text lives in `BEGIN_TEXT` / `END_TEXT` dictionaries in the
  same script, keyed by snake-case audio key. A new role needs entries
  for every audio key its steps use. The script supports regenerating
  one key at a time; read its argument handling at run time before
  running it — the exact invocation and output paths were not verified
  for this draft and are not stated here.

## Audio clips and the client registry

- The script's header names its outputs: `assets/audio/` (night begin,
  each role's begin clip, night end) and `assets/audio_end/` (each
  role's end clip). The engine marks end clips with `isEndAudio`
  (`packages/game-engine/src/platform/audio/audioQueue.ts`).
- The web client resolves `audioKey` values through its current
  werewolf audio registry. Update the registry and its contract test at
  `packages/web/src/games/werewolf/audio/__tests__/audioRegistry.test.ts`
  along with engine step declarations. A missing clip is a registration
  failure; do not rely on the removed pre-port registry behavior.

## Badge

Badges are derived from the role's raw portrait by
`scripts/process_avatars.py`, which reads every `assets/avatars/raw/*.png`
and writes `assets/badges/web/role_<id>.webp` (128px) and
`assets/badges/png/512/role_<id>.png` alongside the web avatar. The
werewolf encyclopedia list reads the 128px badge through
`packages/web/src/games/werewolf/assets/roleBadges.ts`, which throws when
a role has no badge. `scripts/badge-config.mjs` is a legacy emoji map and
is not part of the current pipeline.

## Avatar and role art

- `HAND_DRAWN_AVATAR_IDS` and `AVATAR_RARITY` live in
  `packages/game-engine/src/product/rewards/catalog.ts`. Adding a
  hand-drawn avatar means adding its id and rarity there, following the
  existing entries.
- Hand-drawn portraits for the web client are
  `assets/avatars/web/<id>.webp`, loaded by
  `packages/web/src/components/avatar/avatarSources.ts`, which throws
  at import when an id in `HAND_DRAWN_AVATAR_IDS` has no file. Raw
  avatar source files live under `assets/avatars/raw/`. In-game role
  badge art belongs to the werewolf web client. Update its current role
  presentation mapping and tests when the new role needs custom art.
  Write the new role's prompt in `docs/portrait-prompts.md` (style
  rules, references and the shared prefix live there), generate on pure
  white, cut out to a transparent 512px RGBA PNG in
  `assets/avatars/raw/<id>.png`, then run `scripts/process_avatars.py`.
