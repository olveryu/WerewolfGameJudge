# Reward thumbs

Pack cards and the collection grids (appearance, unlocks, shard exchange) show a baked still of
every stage-drawn reward through `RewardStill`. The stills live in
`assets/reward-thumbs/<frame|seatFlair|seatAnimation|pet>/<id>.webp` (288×288 WebP q85), loaded
by `packages/web/src/features/product/stills/rewardStills.ts`:

- Seat flairs and seat entrances (Pixi-only): the preview tile with its white plate, with a
  quarter tile of room on each side (`BAKED_STILL_BLEED`).
- Frames and pets: their spec's SVG still (`decorationStill.ts`) rasterised to fill the file: a
  frame's box (the avatar plus its overflow) with the opening clear, `RewardStill` laying the
  viewer's avatar beneath; a pet's own artwork.

## Which frame

Frames and pets have one picture, their SVG still (`scene/decorationStill.ts`): each layer at its
`stillAt` moment, else its `phase`; particles (dots, lines, rings, flowing dashes) are left out. The
rest of this section is about seat flairs and entrances.

- Seat flairs: `FLAIR_THUMB_FRACTION` (50%) of the slowest loop.
- A static seat flair (no looping node, as the ink mythic flairs) is the same on every frame: the
  bake waits for its bitmaps to load and draw (`STATIC_SETTLE_MS`), then takes the still.
- Seat entrances: `ENTRANCE_THUMB_FRACTION` (60%) of `completeMs`.
- A spec where that frame misses the rule (the avatar already shown and the effect still on,
  user ruling 2026-12-04) declares `thumbFraction` beside its own definition.
- An entrance whose effect is too small or faint to read at that frame declares
  `thumbEffectScale` beside it (user ruling 2026-12-04 19:05): the bake magnifies both effect
  layers about the square's centre, the avatar's size and place unchanged. Only the still uses
  it; the played entrance never does. Effects that fade out before the avatar shows, or are
  inherently pale, are not helped by it and keep scale 1.

## Drift gate

`rewardStills.contract.test.ts` pins every still's frame in `assets/reward-thumbs/manifest.json`:
the fraction, the timeline, and a digest of what decides the picture there (an entrance's avatar
pose, both effect layers' recorded graphics instructions at that moment and their
magnification, a flair's node tree); for a frame or pet, a digest of its SVG still, bitmaps
embedded. When a spec change fails it:

1. Run the **Maintenance · Reward Thumbnails** workflow (`.github/workflows/reward-thumbs.yml`) with
   `mode=final` and `targets` set to the failing ids (`frame:<id>,seatAnimation:<id>,…`).
   To pick a new `thumbFraction` or `thumbEffectScale`, run `mode=candidates` with `fractions`
   (and `effect_scales`) first and compare the PNG frames,
   `reward-thumbs-out/<kind>/<id>@<pct>x<scale>.png` (`x0` = the spec's own scale).
2. Copy the artifacts' `assets/reward-thumbs/<kind>/<id>.webp` into the repository.
3. Update the manifest: `npx vitest run src/features/product/stills/__tests__/rewardStills.contract.test.ts -u`
   (from `packages/web`).

The digest covers what the spec draws at the baked moment, not the renderer: a change to the
shared Pixi stage (filters, blend, the avatar's own rendering) is re-baked by hand. The entrance
digests serialise Pixi's recorded graphics instructions, so a Pixi upgrade that changes their
shape turns many pins red at once without any picture changing: re-bake a sample, and if the
stills match, update the manifest only. A shard
with no target in it uploads nothing; the artifacts hold only that run's stills.

## A new reward

A catalog id without a still stops the bundle at start-up (`rewardStills.ts`), the bake's bench
included. The workflow's first step copies an existing still of the same kind to every catalog
id without one, or any still for a kind with none yet (`stand-in-new-stills.mjs`), builds, then deletes every still before baking. Name
the new ids in `targets`, then follow steps 2 and 3 above.

## Locally

```sh
node scripts/reward-thumbs/stand-in-new-stills.mjs  # stands in for new rewards' stills
pnpm --filter @game-judge/web run build
git clean -n assets/reward-thumbs  # lists the stand-ins (and any other untracked still)
git clean -f assets/reward-thumbs  # drop them before baking; copy baked stills in afterwards
node scripts/setup-d1-migrations.mjs
THUMB_MODE=final THUMB_TARGETS=seatAnimation:<id> \
  pnpm exec playwright test --config scripts/reward-thumbs/playwright.thumbs.config.ts
```
