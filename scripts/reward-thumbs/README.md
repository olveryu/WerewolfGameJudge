# Reward thumbs

The gacha reward cards show a baked still of each seat flair and seat entrance (both are
Pixi-only); frames and pets draw their own SVG instead. The stills live in
`assets/reward-thumbs/<seatFlair|seatAnimation>/<id>.webp` (288×288 WebP q85, the preview
tile with its white plate), loaded by `packages/web/src/features/gacha/pack/rewardStills.ts`.

## Which frame

- Seat flairs: `FLAIR_THUMB_FRACTION` (50%) of the slowest loop.
- Seat entrances: `ENTRANCE_THUMB_FRACTION` (60%) of `completeMs`.
- A spec where that frame misses the rule (the avatar already shown and the effect still on,
  user ruling 2026-12-04) declares `thumbFraction` beside its own definition.

## Drift gate

`rewardStills.contract.test.ts` pins every still's frame in `assets/reward-thumbs/manifest.json`:
the fraction, the timeline, and a digest of what decides the picture there (an entrance's avatar
pose and both effect layers' recorded graphics instructions at that moment, a flair's node
tree). When a spec change fails it:

1. Run the **Reward Thumbs Bake** workflow (`.github/workflows/reward-thumbs.yml`) with
   `mode=final` and `targets` set to the failing ids (`seatAnimation:<id>,seatFlair:<id>`).
   To pick a new `thumbFraction`, run `mode=candidates` with `fractions` first and compare the
   PNG frames.
2. Copy the artifacts' `assets/reward-thumbs/<kind>/<id>.webp` into the repository.
3. Update the manifest: `npx vitest run src/features/gacha/pack/__tests__/rewardStills.contract.test.ts -u`
   (from `packages/web`).

The digest covers what the spec draws at the baked moment, not the renderer: a change to the
shared Pixi stage (filters, blend, the avatar's own rendering) is re-baked by hand. A shard
with no target in it uploads nothing; the artifacts hold only that run's stills.

## Locally

```sh
pnpm --filter @game-judge/web run build
node scripts/setup-d1-migrations.mjs
THUMB_MODE=final THUMB_TARGETS=seatAnimation:<id> \
  pnpm exec playwright test --config scripts/reward-thumbs/playwright.thumbs.config.ts
```
