---
name: WerewolfGameJudge
description: A multi-game judge for people playing together.
colors:
  primary: '#24211F'
  primary-light: '#554F48'
  primary-dark: '#060504'
  primary-container: '#D9CFBA'
  primary-container-hover: '#C8BFAB'
  primary-container-pressed: '#C0B7A4'
  seal: '#A22F21'
  background: '#FAF6E9'
  surface: '#FFFDF8'
  surface-hover: '#EEE8DC'
  text: '#24211F'
  text-secondary: '#554F48'
  text-muted: '#6B6258'
  text-inverse: '#FFFFFF'
  border: '#CFC2A9'
  border-light: '#ECE2CE'
  track: '#CFC2A9'
  track-light: '#E5DBC7'
  success: '#1A9A4A'
  warning: '#B87D08'
  error: '#D13438'
  info: '#2563EB'
  wolf: '#C82828'
  villager: '#1A9A4A'
  god: '#7B3FBF'
  third: '#B87D08'
typography:
  heading:
    fontFamily: "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: '24px'
    lineHeight: '34px'
  body:
    fontFamily: "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: '16px'
    lineHeight: '24px'
  secondary:
    fontFamily: "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: '14px'
    lineHeight: '20px'
rounded:
  small: '8px'
  medium: '12px'
  large: '16px'
  xlarge: '16px'
  full: '9999px'
spacing:
  micro: '2px'
  tight: '4px'
  small: '8px'
  medium: '16px'
  screen-h: '20px'
  large: '24px'
  xlarge: '32px'
  xxlarge: '48px'
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.text-inverse}'
    rounded: '{rounded.small}'
    height: '44px'
    padding: '0 16px'
---

# Design System: WerewolfGameJudge

## Design authority

The latest confirmed product decision governs intent, not a mock's measurements.
Preserve permissions, privacy, readable content and accessible operation independently.
This document owns shared language and experience; game documents own differences.
Instructions and skills govern delivery. Component algorithms describe implementation,
tests verify outcomes and screenshots record reviewed results. Report conflicts and
update the affected layers together; none of them grants design or baseline approval.

### Room decisions

**Current product contracts (not an implementation claim):**

- At equal available width and column count, keep avatar dimensions stable across
  lobby disclosure, identity, night, voting and results, even at reduced height.
  Keep every seat, name, public state and permitted action readable and reachable
  without overlap. Preserve selections on rotation. Prioritize the current action;
  the lookup row must not cover the first or last action, including at enlarged text.
- In the lobby use a vermilion swallowtail bookmark with a disclosure arrow,
  板子 for identity games and 配置 otherwise. Reflect expansion accessibly and
  provide a real 44×44px target. During ordinary play use the upper-right menu,
  including stages, and keep it there after play. One entry per context; show only the viewer's authorized live
  configuration and restore the invoking view and focus on close.
- Use shared Song-style numerals for seating, identity checks, night steps, votes
  and countdowns. Keep the correct value, total where applicable and business unit
  (人、步、票、秒) together, announced once. Night progress uses a fine gold line
  with one position diamond regardless of length. Check digit changes for shifts,
  font loading/fallback and enlarged text in both browser engines.

**Superseded:** height-based avatar compression, prescribed seat counts per row,
universal first-screen fit, the in-play configuration lookup cell and system-only
progress digits. **Pending:** landscape arrangement (including overflow strategy),
configuration during narration. Do not infer these from existing locks.
**In flight:** [room redesign #743](https://github.com/olveryu/WerewolfGameJudge/pull/743);
main at `5be6a5e` still uses the historical layout, directory and font tokens.
Neither the candidate at `cb719a446` nor later unpublished work is the mainline reference.

## Overview

**墨绘手札** takes its ink, light paper and printed titles from the existing identity card and
pack. Ordinary screens look like pieces of the same illustrated game. Keep the original dark
reveal, flip and pack stages, including their timing, sound and reduced-motion paths.
Preserve game-specific imagery, cosmetics and meaningful faction colors.

The active palette is defined by `packages/web/src/theme/colors.ts`; sizes, typography, radii
and shadows live in `packages/web/src/theme/tokens.css`. These implementation files are the
source of truth.

## Player art direction

**松墨与朱印** is one physical game set. The box, decks and dealt cards look printed;
the instructions look like the owner's hand-annotated notebook. These are content roles,
not alternate themes. A paper background alone does not establish a reading hierarchy.

### Three illustration roles

| Role                | Treatment                                                                                   | Boundaries                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Printed art         | Detailed ink paintings on boxes, identities, packs and collectables                         | Keep original portraits and cosmetic layers. Change the setting, not the character. Never apply a unifying filter.             |
| Illustrated content | Brush contours and translucent colour on a specific object: horn, die, trophy, flag or tool | Use `ActionArt` for gestures and task diagrams. Show the action beside the object; don't substitute emoji or a repeated badge. |
| Function            | Single-ink `InkIcon` silhouettes with pressure and tapered ends                             | Follow the control's ink. Keep a text or accessible name; avoid physical scrolls or miniature scenes in keys.                  |

Warm fibrous paper, pine ink, restrained wash and vermilion seals connect the three.
Keep faction, team, ballot, rarity and drawing colours true. Use a black brush key on
paper and a vermilion key on a dark reveal. A thin brush annotation and a directional
arrow distinguish open from closed without competing with the art.

### Reuse in game mockups

Before drawing a screen, identify the player's question and the production component that
answers it. Show the existing shell, controls and overlays in the mockup. Mark proposed
extensions separately from existing behaviour. A static approximation is not a new
specification for a shared control.

Mockups express design intent, information hierarchy and visual direction. They do not prescribe
implementation. Judge differences by their effect on the user, not their size. Even a visibly
different layout can be appropriate when it preserves that intent and respects the design
system, established interactions, accessibility and required business information.

Explain conflicts and recommend a resolution. Correct the mockup rather than hiding required
content or adding a one-off control just to match it. If the design reveals a genuine gap,
evaluate a shared improvement and its impact on existing consumers. Before changing an
explicitly approved decision, follow [visual approval](../packages/web/AGENTS.md#visual-approval).
Verify real content, focus, scrolling and touch targets at narrow widths.

Give each game a recognisable object that explains play. For example, show how a vote
connects a drawing to an answer and who scores. Before reveal, keep the answers anonymous;
use an explicitly labelled example to teach scoring. A recoloured list, a different heading
or a decorative illustration alone does not explain that relationship.

Review the populated guide, roster, secondary actions, waiting, spectator and failure
states, results, review and export alongside the main task where applicable. For each,
check that the viewer can identify the current state, the next action or reason to wait,
and the relevant people or outcome without relying on the background. Keep shared
confirmations familiar; do not invent a themed variant for each game.

### Screen coverage

On a phone, show each fact once. Prefer a short illustrated cue beside the task over a
second introductory block. Keep the live werewolf player total alongside the board name
in creation, nomination and room settings; the footer holds the action and any blocking
reason, not another total. Reclaim repeated labels and space before reducing content.
Within each faction, display matching presets in printed order and other lineups in the
supplied order. This never changes the deal or the folded cover's key-role order.
The expanded board's paper ends with the faction slips, above the guide and selection keys.
In the role picker, mark selected portraits with a faction wash, an ink underline and a
vermilion check at the upper right. Reserve the opposite corner for the variant mark.

- **Choose and seat:** keep key roles when folded, the full lineup and both actions
  when open. Print wolf red, god violet, villager green and third-party ochre on
  individual slips. The room's paper ends at the roster, above the seats. On a role
  tile, put variants at upper left and the white check on a red seal at upper right.
  Tap selects, hold opens details, change variant inside the introduction.
- **Listen and collect:** put account, collection, display and about rows on one continuous sheet.
  The profile sits on a landscape above the growth bar and portrait fan. Show the unlock fraction
  and games played on their respective entries. Open 我的战绩 as a page (a subpage within the
  room settings panel), not inline. Only standalone settings adds 音乐设置; in a room the existing
  host and phase rules still own it. Show each track, mood and audition with the volume control.
  Keep selection independent of audition: the check marks the chosen track, the stop
  key the one playing. Collection, exchange and appearance share a ringed category
  row and a section label opposite the rarity picker. The album fraction and progress
  use the entire category regardless of filter; reserve 100% for a complete category.
  Keep locked names out of both thumbnails and captions. Preserve the static avatar
  frame when reduced motion disables the live scene. Keep a single live
  preview above the picker and only the confirm action below. Across all six pickers,
  put the equipped seal at the upper left and a pending circled check or lock at
  the upper right. Keep only the caption below the art. Pets use the same
  confirmation as other equipment; a locked pet can be inspected but never replaces
  the draft. Keep collection art free of coloured tiles and glows. Put rarity ink
  on the label. Exchange rows pair each
  real preview with its rarity, name, price and action, shortfall or ownership mark.
- **Open packs:** a red moon and plum branches for ordinary, gilded moon and pines for
  golden. Centre the chosen cover portrait; its fade never applies to reward art.
  Show the guarantee beside a fan of card backs, not sample drops. Check signed out,
  empty, single, chain, reveal, rates and illustrated sources. Keep each new item or
  duplicate payout next to its reward, not just in the total. The tilted shelf and
  tear use the same print. A welcome pair shows no inventory; distinguish sign-in
  from guest binding. Separate daily login from game rewards in the empty state.
  Keep the single-pack type and five-card totals together on the dark stage.
  In the disclosure, show a worked duplicate conversion and group illustrated
  games by their registered daily targets.
- **Play:** use the game's public phase name for the assistant introduction. Refresh
  suggestions on a phase change without resetting the conversation or moving its bubble.
  Check party size, captain and mission history together; keep private clues
  separate from the team track. Keep the canvas white, colour samples accurate and
  symbol targets clear. Give the winner emphasis without hiding the remaining ranks.
- **Support:** distinguish waiting, offline and retry on the original launch art.
  Keep the moon and wolf visible above the status, explanation and native retry key.
  Show recovery only while entry is still pending, never on a delay.
  Recovery and retry share one entry path. A later network event supersedes an earlier
  check; neither a pending login nor a mounted web-view is restarted on reconnection.
  Keep diagnostics in system type with readable timestamps, source, filters and raw
  details. Pair each source count with its legend, and show the exception count on its
  filter. Mark exceptions in words as well as in red.
  Use the full phone page for diagnostics and the existing side panel on desktop.
  Show the room number in the summary and use the selected time zone throughout.

### Shared presentation

- Use `ScreenHeader` for pages. Home and `RoomShell` keep their layout but must use
  `page-header-surface`. A player panel uses `ink-divider` on the title **or** the tab
  row, never both. A small glance sheet needs neither. Do not paint local header borders.
- In rooms, keep the menu immediately before the account in the shared header. An illustrated
  lobby starts with its status and artwork, not a separate game title row.
- Print the title once. Do not prefix a page or section with a decorative character from
  its name. Keep meaningful seat, outcome, penalty and selection marks.
- Use `GameRules` for both guide entries, `RoomInformationDialog` for game configuration
  and `Disclosure` for folds. Pass structured data, not a second header, a painted
  screenshot of text or a game-specific copy of the layout.
- For count-dependent rules, derive the public plan from engine queries once per game.
  Reuse it for the configuration preview, room settings, 本局 tab and track details.
  Show the effect, who acts, what stays private and the exception, not just a power name.
  Keep the full guide useful without a room; never infer this room's rules from defaults.
- Choose a reading structure **before** formatting the copy. `GameRules` uses `steps` for
  actions in order, `ticks` for independent instructions, `rows` for condition → outcome
  comparisons and `track` for numbered positions (repeated effects are valid). Keep short
  prose short. Don’t join people, powers or conditions into a headline, highlight whole
  paragraphs, or parse prose back into objects. Keep exceptions in the full guide as well.
  Derive room rows from the same public settings used in configuration; omit disabled tools.
- Line up comparisons on shared grid tracks. Align circles by their numerals, not by the
  amount of copy below. Let a complete item wrap before its contents and allow long names,
  identifiers and enlarged text to break. Verify the available **content** width and
  circle centres at narrow widths, landscape and enlarged text when visual checks are approved.
- For private recognition use only the engine's viewer-specific `recognition.people`,
  one seat per entry. Never recover an identity from the roster, copy, or list order.
  Keep the original reviewed text for catalogues. Never carry private results into public
  timelines or exports. Show an object's name once; group tied winners by their stamps.
- Use `ReadingRows` for distinct consequences (removed, retained, settlement, next step).
  Route restart decisions through `restartConfirmation`, including subject and audience
  restrictions. The menu and action zone must convey the same consequences. Admin review
  distinguishes charges, publication and unchanged evidence, without decorating data cells.
  Preserve original user-authored text. Empty, pending, failed and partial results are different:
  name the affected resource, keep retry actions and do not turn missing data into a zero.
- `components/InkNotes.css` owns the reading marks. Use `ink-note` for the one lead,
  `ink-steps` for an ordered instruction, `ink-ticks` for tips, `ink-underline` for
  short labels and `ink-aside` for a supporting rule or consequence. Use `ink-card` for
  one compact set of comparable facts or an editable physical card, not each row. Keep long passages
  in the system face. Marks follow real content; never guess emphasis from a substring.
  Use `ink-empty-mark` with a relevant `InkIcon` for empty views, not errors or loading.
- Use `ink-circle` for a short goal or role label, never a paragraph. Mark the pivotal
  phrase with `strong.ink-focus`; the wash follows the phrase across line breaks.
  Keep ordinary words readable without colour or decoration. In strategy folds, identify
  the first authored role reference, separate pitfalls from recommended actions and pair
  each role name with its own rule. On dark identity cards use the lifted reveal inks.
- A landscape inside a fluid key or banner uses `--mountain-scroll` at natural proportions
  with a wash fading to both edges. Do not end its mask at a percentage of the text row.
  Pack windows use wordless print layers beneath live portrait and reward content.
- Keep art away from hit targets, private information, drawings and vote colours.
  Don't put tape on every row. Keep the printed boxes, card depth and portrait artwork.
  Preserve the separate launch and WeChat login artwork.
- For a new screen, game or role, inspect the entry **and** its open panel, nested
  content, empty and populated states, and applicable public/private views. Check
  narrow and large-text layouts after implementation. Source checks guard ownership;
  they do not approve the visual result.

### Design the content, not just the frame

Cover the page header and look at the middle of a populated screen. A player should still
recognise the activity, find the important result or choice, and see what it depends on.
Paper, a brush heading and a list of equally weighted label/value rows do not pass this test.
Give each group one focal point. Keep supporting facts quiet and comparable.

- **Actions and private information (行动与秘密情报):** use `ActionArt`
  for a hand-drawn object tied to the actual task, not a second button. Show the gesture
  beside the instruction, the object beside its title and the permitted portrait, and the
  conclusion beside the checked subject. Use a stroke and words for a blocked ability.
  Only render the viewer's projected subjects. Disguises share their visible role's art,
  wording and colour; show ambiguous candidates equally. Never parse sentences or nicknames
  to choose a drawing. Preserve the original acknowledgement and late-join behaviour.
  See [the action zone](room-action-zone-design.md#44-行动区的状态).
- **Stage tasks:** illustrate the current work, not just the game. Cover choosing, writing,
  drawing, guessing, handing over, waiting, retrying and revealing. A selected draft is not
  a submission. Keep icons out of live announcements, preserve the keyboard layout and keep
  decorative drawing separate from the player's canvas and from tappable game symbols.
- **Rewards:** show the object earned, its name and quantity next to the condition. Use the
  same normal and golden pack art language as the shelf. Group daily targets by the actual
  game count. Pair each MVP threshold with its **total** reward, not an apparent bonus.
  Keep exclusions visible. Probability comparisons stay in a table with aligned numbers.
- **Stats:** lead with the game's meaningful result, then the supporting counts and units.
  Pair a rate with its denominator; never invent a win rate for a creative game. Keep
  settlement notes distinct from totals and syncing distinct from an empty record.
- **Room setup and rules:** illustrate the decision with a relevant game object, the actual
  lineup or a short sequence. Show what a timing choice controls. Keep explanations beside
  their controls, including consequences and exceptions. A sparse screen needs context,
  not a larger form or filler. A short public configuration is a compact reference card;
  a long guide needs scrolling space. Never infer a hidden role or expose a private option.
- **Party tools:** distinguish seated and waiting players with named groups and counts.
  Keep names, seat actions and the host readable. Edit an identity as one card with its
  name, description and quantity together; keep deck totals and validation outside it.
- **Feedback and settings:** distinguish a message from a reply, and delivery from
  resolution. Keep author, time, status and recovery actions readable. Use a small
  illustration or mark for a settings group, not a competing badge on each control.

Use structured values from the owning feature, not text matching or a second rules table.
Shared components own the layout; game-specific art and meaning come from the game.
Never bake labels into art, add decorative tap targets or rely on colour alone. Allow a
long label, an unavailable illustration or a second reward to change the layout naturally.

**Visual review:** capture the opening view and the content below the fold, with a short
and a populated example. Open a secondary view and inspect an expanded group. Follow the
[player reference and adaptation rules](game-ui-mock-design.md#mobile-ui-quality-gate). Verify numbers stay with their units,
choices and warnings stay visible and all content remains reachable. Identify mockups,
isolated fixtures and live journeys separately; a passing layout check is not art approval.

## Colors

**松墨与朱印** uses ink brush strokes for primary actions and vermilion for small stamps,
annotations and selection marks. On the dark reveal and pack stages, the primary key also uses seal ink.
Keep the identity palette faction-neutral, including on previews and repeat views. Print the
bag and reward windows with painted landscapes behind the art. Ivory surfaces sit on a warm paper
background; ink and warm greys establish hierarchy. Success, warning, error, info and
faction colors retain their semantic meanings rather than serving as decoration.

Text and primary actions on the shared background and surface must maintain at least 4.5:1
contrast. The focused palette is verified in `packages/web/src/theme/colors.test.ts`.

Edges follow WCAG 1.4.11. An edge that alone shows a control is there (a field, a checkbox, a
switch) reads `--field-border`, 3:1 on every shared surface. The hairline greys (`border`,
`borderLight`) draw card and key edges and separators where the label and icon already identify
the control, so they stay quiet by default; under `prefers-contrast: more` the publisher reinforces
them to the field-border ink (`moreContrastColors`), pinned at 3:1 on the background, the surface
and the pressed face. A control's state never rests on an edge or a fill alone: a selected, current
or unavailable control also changes its text, icon or ink, so the quiet default edges and the
momentary pressed fill carry no state. Under forced colors the system palette replaces those
tints and inks, so `global.css` also gives a selected key (`aria-pressed`, `aria-checked`,
`aria-selected`, `aria-current="page"`, `data-active`, a checked choice) a Highlight fill with
HighlightText ink. The unfilled part of a track a filled part moves along (a spinner's ring, a
progress or timer bar, a switch turned off) and a placeholder fill read `--color-track` and
`--color-track-light`, never an edge token: the reinforcement leaves them alone, so the filled
part stays apart from its track. Under `forced-colors: active` the system palette replaces the colors and
drops every shadow, so a key's pressed and unavailable faces have one system-colour equivalent:
a ring inside the edge when pressed (`components/press.css`, with every other press look) and
GrayText when unavailable (`global.css`). Each state reads by its line, wherever the key draws its
focus ring: focus is one solid line, press one dotted Highlight line, and pressed while it has the
keyboard focus a double line filling the band inside the edge (three rings wide, within a small
key's inline padding; an xs key and a zero-padding text key overlap their label by one ring while
held). Dotted belongs to the press alone, since a dashed edge is a rest look (an empty seat, a used
number key); no other stylesheet draws a dotted line. On a selected key both are drawn in
HighlightText on the fill: the dotted line one ring in, off its HighlightText border, the double
line in the same band as on any key.
Nothing is drawn outside, where a scrolling list or a frame clips. No
component focus rule sets ring geometry above press.css's doubled ring (contract:
`press.contract.test.ts`). A component adds a
forced-colors rule only where its colour itself carries meaning (the spinner's arc).

Team colours have one source: the semantic tokens `--color-team-a-ink`, `--color-team-a-paper`,
`--color-team-b-ink` and `--color-team-b-paper` (`teamAInk`/`teamAPaper`/`teamBInk`/`teamBPaper` in
`colors.ts`). Every surface that tells two teams apart (a team game's stage, the roster sheet's team
sections, the review's team tones) reads these tokens and never a raw hue or another token standing
in for a team. A shared component takes a team through the closed `TeamTone` (`teamA` | `teamB`,
`colors.ts`) in its own tone set, never a colour value: a `Tabs` item's `tone` (an underline tab's
bar, label and tint; a selected segmented tab's label and fill) and a `link` `Disclosure`'s
`tone` (required); the component maps the tone to these tokens in its own stylesheet. A team ink stays at 4.5:1 on white; a team is always also named in text, never shown
by colour alone.

The identity reveal has its own scoped palette, `revealColors` (`--reveal-ink`, `--reveal-paper`,
`--reveal-muted`, `--reveal-warn-text`, `--reveal-win-icon`): ink and paper, the same for every role
and game so no colour gives a faction away, used only on the reveal's dark ground (the lifted warning
and success hues are not for any other surface).

The card-pack opening has its own scoped palette too, `packStageColors` (`--pack-stage-ground`,
`--pack-stage-text`, `--pack-stage-key-fill`, `--pack-stage-key-fill-hover`, `--pack-stage-key-edge`,
`--pack-stage-focus`), kept apart from `revealColors` and read only on the pack stage. The stage root
hands it on through stage-scoped properties: the shared `Button`'s `stage-secondary` key reads
`--stage-key-*` (a translucent veil of the ivory type, so it never outweighs the stage's one primary
key), and every focus ring on the stage reads `--stage-focus` (the ivory; the theme's primary ring
is under 3:1 on the ink). Another dark stage that needs these keys names its own `--stage-key-*`;
each stage with a filled key (identity reveal, pack opening and boot splash)
names `--stage-key-primary-*` for the `stage-primary` key.

The pack stage lays out the chain, scrollable results and actions in normal flow. Both the
five-card grid and the summary size their rows from the artwork, stamps and wrapping labels.
Deal from the bag to the measured card positions, not a second set of layout coordinates.
Keep the keyboard scroll region in the dialog focus order only after landing. A summary's
actions stay outside that region. The printed review uses the paginator's scoped type, spacing
and border metrics; the on-screen review follows the reader's text scale.

The boot splash and WeChat entry keep the original full-colour night art, centred crop
and lower shade. Adapt foreground controls to the night palette, not the illustration.
Keep the splash palette in the initial stylesheet: neither rendering nor failure recovery may
depend on the app starting. A malformed asset list shows the refresh action and throws before
download. The native progress bar reports bytes and milestones, not simulated progress.

## Typography

Except for [room progress](#room-decisions), use `--font-family-system` for headings, role names, seat marks,
seals and primary keys. `--font-family-print` aliases that same system stack. Preserve
equipped name styles. Align numeric columns with
`font-variant-numeric: tabular-nums`. At the default root size, page and
decision titles are 24px, board names 22px, regular actions 20px and role labels 18px.
Use 16px for body copy and 14px for supporting text. Reserve smaller steps for compact
marks such as numeric counters, not instructions or recovery actions.
Centre decision titles and subtitles together, including when a close key is present. Keep
form fields and reading text start-aligned; a sheet's navigation header has its own layout.
Pair filled brush strokes with ink outlines. Board summaries show an explicit 展开 / 收起
marker; the entire summary toggles. Both the summary and the expanded roster use framed paper
labels, but only the expanded roles open a preview. The local Ma Shan Zheng subsets
([SIL OFL](../packages/web/src/theme/MaShanZheng-OFL.txt)) are for offline box artwork only.
Keep the pack and identity reveal stages independent. Headings,
body text and secondary text follow the fixed token scale; avoid copying sizes into components.
Sizes are rem, so text follows the reader's text size (16px at the default root), and line heights
are unitless ratios (the step's line box over its size), so a box that inherits one keeps the
proportion. A box that sets a size and no line height inherits its parent's ratio, which is the
default; a box whose size has a line height of its own in the scale (a display title, a step that
must keep a fixed line box) pairs it explicitly. A `line-height` is a `--line-*` token, a bare
number or `normal`, never a length (Stylelint `declaration-property-value-allowed-list`); a size
outside the scale (the reveal's ink type, the pack card name, the admin metric) has its own
`--line-*` beside its `--font-*`. A length that must equal a step's line box (a height, a padding)
is `calc(var(--font-<step>) * var(--line-<step>))`. Layout that counts label
widths in JavaScript (the room menu's tile shapes) counts them at the default root size; a
reader's larger text wraps a label inside its tile.

Tiers are told apart by size, not by grey: the secondary ink (`textSecondary`) and the muted
ink (`textMuted`) are nearly the same colour (contrast between them about 1.1), so the
auxiliary tier uses `--font-caption` and smaller and the secondary tier `--font-secondary` and
larger. A group heading is the shared `SectionHeading` (secondary size, semibold, secondary
ink, no colour bar); the tier under it (a stats subheading, a fold header) is caption semibold,
and its rows caption normal. The report theme keeps its own two tiers apart by colour.

## Layout

Use the shared spacing tokens. The home page stays one column up to its 960px cap, so a foldable
widens it without regrouping; game screens, catalog pages and room workspaces retain their own
existing width owners and responsive rules.
Respect safe-area insets and maintain the existing 44px minimum touch target.

A region that scrolls inside a fixed layout says so with one shared primitive per direction:
`inlineScroller` (`INLINE_SCROLLER_CLASS`) for a horizontal row, which hides its scrollbar and
fades the edge with more content beyond it; `blockScroller` (`BLOCK_SCROLLER_CLASS`) for a vertical
region, which keeps its scrollbar, fades only its bottom edge while more content lies below (a top
fade would cover heads pinned to the top) and shows no fade when the content fits. The fade band is
a pair of custom properties overridden together on the user's own class, from a size and range pair
defined together in `tokens.css`. A page never writes its own scroll fade.

A region bounded by fixed chrome, or whose text must stay legible to its edge, takes a scroll
shadow instead of a fade (Modern Web Guidance `scrollability-affordance-hints`): the pinned row of
a dialog's keys or the action zone's lookup bar (`pinnedEndRow`), and a region between fixed blocks
(`scrollEdge`, `SHADOW_SCROLLER_CLASS`), with a shadow over its top edge once content has scrolled
under it and over its bottom edge while more lies below. Content in such a region is marked in
whole units (`WHOLE_UNIT_CLASS`: a key row, a line, a track, a secondary section's heading with its
first key row); where the region is sized to the window, it ends under the last unit that fits
(`fitWholeUnits`), so at rest no half line or empty key frame shows and no empty band is left where
a unit lies past the edge. Units marked `LEAD_UNIT_CLASS` (the status sentence, the viewer's own
step) take the height first.

## Elevation & Depth

Use restrained, layered shadows in `tokens.css` to give information panels, interactive cards,
and buttons distinct physical depth. Dialogs sit above the underlying content without heavy
framing, and the surrounding paper stays quiet.

### Tactile redesign

- **Direction:** a real tabletop-game feel, like handling cards and game pieces,
  textured but not overly cartoonish, for cards and buttons throughout the app including the
  admin console.
- **Material finish:** clean and refined, like a new tabletop game, with subtle material
  character rather than obvious wear or aging.
- **Paper surfaces:** layer fine grain on ivory; reserve stronger edges for movable pieces.
  Paper character should be clear but restrained, with visible edges and gentle depth and fine
  texture that does not interfere with drawing or reading. This direction includes large drawing
  surfaces, small cards, headers, and the room's bottom actions. Settle the exact visual balance
  in implementation review.
- **Drawing surface:** make the canvas look like a flat sheet of drawing
  paper on the tabletop, with a fine paper edge, soft shadow, nearly white interior, and barely
  visible texture. Do not add lines or decorations over the drawing area.
- **Room actions:** the room has no fanned hand of cards. What the viewer has to do stands in
  the action zone at the bottom edge as flat, full-width keys built from the shared button;
  everything else is an entry of the header menu (an icon tile, or a full-width danger-outline
  key for a destructive entry)
  ([room-action-zone-design.md](room-action-zone-design.md)).
- **Header:** present the header as a flat paper information strip, with a
  lighter edge and shadow than the action keys. The whole header must not look clickable; actual
  controls inside it remain individually identifiable.
- **Information cards:** use thinner paper pieces with lighter edges and
  shadows than interactive keys. Actual buttons inside remain distinct without a heavy,
  raised button treatment.
- **Button material:** apply the same paper material to actual action buttons
  throughout the app, the room's action keys included. Preserve existing button roles, colors, and
  feedback; do not make titles, status text, or the original room seats look like buttons.
- **Room status slips:** Werewolf, Avalon and Secret Hitler use compact paper
  status strips. Keep long instructions intact and allow them to wrap; voting strips show
  submitted counts and pending seat numbers without revealing ballots. Once everyone submits,
  show the pending reveal and any available countdown instead of an empty seat list.
- **Avalon:** the flag heads the current proposal. Pair the leader's public portrait
  with the required spaces, then the confirmed seat numbers. Never show local picks on
  the board. Use the same public portraits for the picker, team and public ballot rows.
  Keep the record and review tall enough to read a round or the five-seat roster.
  Use the landscape result, roster and mission timeline in both the review and shared image.
  Secret mission cards are totals only, never attributed to individual players.
- **Secret Hitler match record:** reuse the Avalon record's paper cards and navigation styling.
  Keep government ballots, policies and presidential actions distinct; do not infer a combined
  chronology or reveal individual secret votes.
- **Role-preview labels:** retain the compact faction-colored label shape for
  clickable role previews, with a fine paper texture and shallow edge and shadow. They should
  remain visually thinner than action keys, not become chunky buttons.
- **Paper-surface implementation:** the shared paper texture and layered edge shadows cover
  headers, room information surfaces, drawing canvases and action buttons, with the
  same material applied to game, role and navigation cards. The drawing texture is visual only
  and is not included in exported artwork.
- **Surface roles:** `tokens.css` exposes separate texture and shadow tokens for panels, cards,
  headers, buttons and drawing surfaces. Use the role that matches the surface's
  purpose, not whether its markup happens to be a button. Existing tabletop shadow tokens map
  to the corresponding surface shadows; pressed, disabled and selected states remain owned by
  components. Theme overrides must be applied at the document root so dependent tokens resolve
  together. This provides a foundation, not a theme switcher: colors used directly in TypeScript,
  special artwork and component-specific state styles also need consideration for a future theme.
  `applyColorTokens` publishes the colors and the pressed looks derived from them as one adopted
  stylesheet on `:root` (with the
  `prefers-contrast: more` overrides), so changing a future palette updates that color publisher
  as well as the CSS surface tokens. Textures and shadows are decorative, not the sole indication of an action or state.
- **Consistency:** keep the tactile styling similarly noticeable across the site, rather than
  making the home page and admin console more restrained than game screens.
- **Visual intensity:** noticeable at first glance but not exaggerated; cards and buttons should
  have discernible depth without overpowering the content.
- **Surface roles:** informational panels and interactive cards should feel physical, but their
  depth should differ to help distinguish information from actions. Use a
  light paperboard edge on information cards. Player headers use a single ink rule and open
  icon keys. Keep game boxes on paper shelves with a labelled count and arrow on each entry.
  Both tiers and individual games use the [paper box template](../scripts/game-box/README.md):
  a wordless illustration, a dark unlettered spine and a framed paper title. Print the
  name once on the front only, with no decorative stamp or reserved stamp space. Current
  illustrations are placeholders; replace the flat art, not the lettering or the rendered box.
  Each game uses that same source for the wordless 3:1 guide panorama (`gameGuideCover`)
  and a square detail for recent rooms, match records and stats (`gameArtwork`). Warm the
  panorama on the guide shelf, not the square. Never crop the finished box into either.
  A category opens its shelf directly. In creation, tapping a game opens a `PickerSheet`
  named for the game: **选择** opens its configuration, **玩法** its existing guide. Back
  returns to the shelf. Do not put a second guide index in the creation header. Home's
  dedicated guide index still opens each guide directly, including the party tools.
- **Game settings and tasks:** keep the checkbox or radio mark visible on paper options. Use
  vermilion for selection and task stamps, not as a replacement for a team's ink or an outcome.
  `ConfigLineup` uses each game's public introduction for its lazy portrait, name and
  whole-card action. Open `RoleIntroDialog` without dealing, reading secrets or touching
  the configuration draft. Keep repeated roles individually accessible. Put Avalon quest
  sizes by round and the applicable Lady note between the board heading and the cards.
  Frame drawing tools and results, not the drawing surface or a symbol's hit target.
- **Marks and records:** use pen strokes for stepper keys, settings entries, notices, waiting
  states and ballot marks. Keep the outcome ink on votes and the team ink on score slips.
  Distinguish selected filters with an inner ink edge. The board index uses a vermilion
  ring around the whole label and count, with an inset outline in forced colours.
  On a split seat board the name can use part of the gap beside the avatar, leaving a clear
  gutter between neighbours.
- **Pack art:** keep the dark stage, role portraits, tear motion and rarity effects. The pool
  determines the sleeve and rarity determines the card paper, never the reward's name or hue.
  The stack and unopened sleeve share a scalloped outline, ribbed seals and folded sides.
  Keep the tear guide between the upper seal and the cut. The strip carries the same finish.
  Landed cards show the layered paper edge even when flat, a hand-drawn frame, a vertical
  rarity stamp and a separate pity stamp when earned. In the rates table the tier label uses
  the dark side of its ink/stock pair on light paper. The disclosure
  lists one tier per row with both pool rates and the duplicate shard payout side by side.
  Use the same paper for summary thumbnails and seal ink for the stage action.
- **Sections and notices:** one ink rule beside the role heading, not a second one beneath
  the preceding row. Keep warning, progress and control labels readable without colour.
  Settled track spaces keep their value and add an outcome mark; double edges mark the current one.
- **Seats:** draw a double pen frame in the gameplay colour for highlighted seats without an
  equipped frame. A real equipped frame retains its own silhouette and gameplay glow.
  Use a distinct outer red stroke for faction highlights, not a warning icon. Put the controlled
  seat number inside the [room menu](room-stage-layout-design.md) and in its trigger's accessible
  name, not on the menu icon, seat markers or HUD.
  Keep the existing avatar geometry, scene, pets, name styles and entrance timing. Show ownership
  separately from level and readiness. Mark the viewer with a vermilion seat number and an
  accessible label, not a separate 「我」 stamp. Keep the host's 「主」 even for the viewer.
- **Configuration:** a checked seal marks a picked role opposite its variant control. Preserve
  faction colours, tap to toggle and long press for details.
- **Action affordance:** distinguish interactive cards primarily through depth: they should look
  more prominent than information panels.
- **Nested surfaces:** treat the outside as a board and interactive cards as separate pieces on
  it; avoid a thick frame around every nested grouping.
- **Buttons (甲·墨线留白):** use a black brush stroke on paper and the vermilion seal on dark
  stages. Secondary actions use a fine hand-drawn ink frame on ivory paper, not a raised edge.
  Quiet keys let the ground show through a lighter frame; information entries use full ink
  with a leading drawing, optional timing below the label and a trailing arrow. Keep destructive meaning through semantic
  colors and sizing, not a heavier button shape. Game selection cards remain visually
  cards. Titles with hidden shortcuts and inline information or progress that opens details should
  retain their title, label, or track appearance rather than look like raised standalone buttons.
- **Other controls:** inputs, switches, tabs, progress indicators, tables, and similar UI also
  follow the tactile language, with treatments suited to their purpose rather than making every
  control a raised card.
- **Room seats:** keep the seat number and dashed empty seat. Show an ink plus to join and
  two opposing arrows to move, neither when unavailable. Use 入座 and 换座 in the accessible
  name and confirmation, not as repeated text inside tiles.
- **Dense tables:** give the table as a whole a physical panel treatment while keeping its rows
  compact, especially on mobile.
- **Dialogs and sheets:** present them as physical panels above the underlying content, with
  clear but restrained separation.
- **Button feedback:** a short, clear press-down and return without noticeable bouncing.
  Do not add a lower edge or a raised shadow to ink frames.
- **Palette:** retain meaningful faction and status colors; avoid multicolored shortcut badges.
- **Background:** keep the light warm ground across the site, including game rooms. Create depth
  primarily through the material of buttons, information surfaces, and cards and their
  arrangement, not a decorative background scene.
- **Layout:** mockups may adjust layout and spacing for visual quality and readability, while
  retaining existing functionality, content, and game flows.
- **Existing art:** retain role illustrations and game art; adapt their framing and layout
  rather than replacing them.
- **Game identity:** use a shared card structure and tactile language across games, retaining
  their illustrations, faction colors, and small game-specific details.
- **Card decoration:** restrained, relying mainly on depth, edges, and layout, with limited
  meaningful details rather than elaborate ornament. Role/identity cards may have a more
  complete, refined collectible frame; ordinary panels and buttons remain restrained.
- **Visual pitfalls to avoid:** childish cartoon styling, cheap-looking heavy black outlines and
  shadows, loud colors, dirty or worn textures, excessive flatness, overcrowding that harms
  reading or interaction, and inconsistent styling between pages.
- **References:** Hearthstone, Yu-Gi-Oh!, and Magic: The Gathering. Desired qualities include
  physical card depth, refined frames and collectible layouts, hand arrangement and selection,
  character art presentation, and an overall tabletop-world feeling.
- **Selected cards:** a selected card should look lifted out and carry a clear selection
  indicator; the momentary press is visually distinct from the persistent selected state.
- **Navigation and actions:** use `InkIcon` for arrows, close, search, share and selection
  marks. Keep platform instructions and game symbols distinct. Recent-room rows use the
  shared card face and the same square cover as Home. Lead with the game name above its room
  code. Show the creation time and arrow only after verification; move them below on narrow
  rows. Use status text only while checking or on failure: a valid room does not imply presence.
- **Product rarity:** keep rarity information but subordinate its color treatment to the clean
  paperboard surface. A selected item has an ink edge and a checked 已选 label; 已装备 is
  a vermilion seal. Neither state borrows the item's rarity colour. Draw the square paper
  edge on the outer card without reshaping or cropping the portrait inside it.
- **Personal pages:** use double rules around the profile and equipped preview, ruled groups
  for account actions and printed labels that wrap on collection, equipment and exchange cards.
  Keep the live scene clear of extra avatar frames. The sealed pack drawing identifies guest
  and empty shelves only; available packs still show the actual stack.
- **Guides and party tools:** use portrait cards with faction brush marks and visible ability
  labels. Tool choices pair the dice and identity-card drawings with native checkboxes; their
  selected ink edge must not change the card size.
- **Unavailable controls:** keep content readable, reduce the tactile emphasis, and make the
  unavailable state or reason clear rather than relying only on fading or color.
- **Action zone:** a paper panel anchored to the bottom edge with a primary-coloured top edge,
  present only while the viewer has something to do. Its keys are full-width shared buttons:
  primary for the action to take, secondary for an optional one, the danger tone for a
  destructive one; a blocked key shows a lock and keeps its own fill, dimmed to
  `--opacity-disabled` (every disabled key, `Button.css`), with no reason printed under it. A question is asked in place with cancel on the left third and the confirm key on the
  right. Keep action names and states immediately readable.
- **Role/identity cards:** explore the appearance of the front and back only; do not explore
  flip animation or change the identity reveal interaction.
- **Screen priority:** player pages follow the device scope in the root `AGENTS.md`; admin
  pages are designed mobile first and adapted for desktop as well.
- **Design process:** present mockups so the user can see and compare the ideas before any
  product implementation: first compare component alternatives side by side, then combine the
  selected treatments into realistic page mockups. Include small samples of previously
  unselected directions; aim for two or three clearly different options per major component
  type, with more for special components. Earlier preferences may be revised after seeing
  them. The mock should be a standalone interactive web page rather than a change to the
  production UI. Its
  first version covers all major component types and their relevant states, not every existing
  component variant individually. Reuse existing art and page structure with fictional accounts,
  rooms, and admin data; do not connect to production data or execute real game actions. The mock
  is reviewed through a local preview with choices given in chat; it does not need
  to save preferences or be deployed online. Provide a page directory and simulated navigation
  between major pages. Page mockups should be high fidelity, with realistic text, art, colors,
  frames, and common states, rather than wireframes.
- **Selected component treatments:** light paper tabletop, soft-tactile buttons and information
  surfaces, clean tactile interactive cards, refined role-card frames, fan-shaped action cards,
  clean recessed fields, tactile dialog panels, and clean table panels. Do not use the heavier key
  and information-panel edges. Unfinished page mockups remain examples, not
  specifications for game behavior.
- **Page mock coverage:** every concrete page and every game should have its own mock, including
  home, rooms, admin, configuration and board selection, dialogs and sheets, role/identity
  cards, and game-action cards. Each game room mock should cover the major states that change
  card or button appearance, without simulating complete game rules. Include user-facing error
  pages; exclude the developer-only performance benchmark.
- **Delivery:** present the complete set of page mockups together rather than delivering a
  small sample first. Compare alternatives in the component gallery, while the page mockups
  initially use one recommended style based on the current preference. Include current-main
  versus redesigned comparisons for key pages such as home, game rooms, and admin. Iterate on
  the mock after feedback. Component options may be mixed, then checked for visual coherence in
  full-page mockups.
- **Open:** review cover composition and role choice density on real devices before extending
  the treatment. The mock does not define navigation or rules.

#### 墨绘手札 rollout checklist

- **Shared system, implemented:** ink and paper tokens, cabinet material, printed headings,
  card and key edges, sheets, dialogs, keypad and notifications. Check high contrast, pressed,
  focus, loading, disabled and error states. Keep avatar decorations unclipped.
- **First path, awaiting visual acceptance:** home, code entry, game shelves, Werewolf boards,
  configuration (art follows the chosen variant, not the slot key), rules, lobby, first night,
  dawn, sheriff and review. The export ticket uses flat ivory to avoid seams. Check split rooms,
  seat pagination, identity privacy and the unchanged special stages.
- **Role encyclopedias:** use the same three-column portrait grid at ordinary phone width
  in the standalone and room guides for Werewolf and Avalon. This does not change the four-seat row.
- **Avalon and Decrypto, awaiting visual acceptance:** public records and the exported journal
  share the same information hierarchy. Avalon separates proposal votes from anonymous mission
  totals. Decrypto compares answers in clue order, never by sorting the code. Only settled history
  supplies comparison cards; live answers remain gated by their reveal steps. Team sheets use
  public portraits and flags, not private keywords or guesses.
- **Later game-specific review:** Secret Hitler, DrawBluff, DrawGuess, FibKing,
  Forehead, Pictionary, SpotMatch, StoryRelay, Undercover and Toolbox.
- **Later product review:** guides, settings and audio, account and history, appearance, unlocks,
  gacha and shard exchange, feedback, errors and WeChat shell. These already inherit the
  shared palette; inherited styling does not count as a page review.

### Admin ledger · 朱批手札

Keep the compact workspace, its shared controls and its mobile page switcher. Use the stitched
paper margin, pine section titles, ink rules and highlighted panel headings. The login uses a
lock; the header is just 管理后台. Use system text for tables, controls and portal content, with
tabular figures and monospace identifiers. Never add a separate admin theme.

Lead with today's figures. Mark actionable counts and failures, not zeroes, with a vermilion
circle. Show the actual series peak, including zero, separately from the graph's scale. Room
rows pair catalogue art with the name; in a tight cell drop the art before the name, host or
count. The labelled lifecycle is not player presence. Keep the room's expanded cell spanning
only drawn columns. Separate inventory numbers from ruled submission cards and place warnings
beside the affected entry. Check these populated views, drawers and expanded rows in the local
mock after browser approval. Visual acceptance is still pending.

## Shapes

Controls and surfaces use the shared radius scale. Full-radius shapes remain appropriate for small
badges and progress tracks. Stylelint (`scale-unlimited/declaration-strict-value`) accepts a radius
only as a token (`var(--radius-*)`) or a keyword; tokens are defined in
`packages/web/src/theme/tokens.css`.

`Avatar` renders built-in hand-drawn portraits with a transparent background everywhere,
including settings, seats and reward previews. Resolve the image origin in `avatarSources.ts`,
not in a page or from the final image URL. Hosts own the surrounding paper, frames and effects,
not the portrait backdrop. Uploads, generated art and fallback paws retain their own treatments.

Avatars are rounded squares at every size: `Avatar.css` alone sets their corners from
`AVATAR_CORNER_RATIO` in `packages/web/src/config/avatarShape.ts`, which `applyAvatarShapeTokens`
publishes as `--avatar-corner-ratio`; the scene draws avatar frames along the same corner.
A square box hugging an avatar (a tile, a seat, a mat, a placeholder standing where an avatar
would) is concentric with it through the shared `avatar-concentric` rule and its `--avatar-inset`;
no stylesheet repeats the ratio or gives such a box a fixed radius. Stylelint keeps corners and cuts off
the avatar, its hosts and stages, and the boxes, and off every keyframe
(`rule-selector-property-disallowed-list` in `stylelint.config.mjs`), and keeps the ratio's name to
its publisher, `Avatar.css` and the concentric rule; ESLint keeps avatar URLs and art inside
`components/avatar`. A seat entrance moves the avatar through custom properties that
`scene/seatEntrance.css` applies. The screenshot gate (`e2e/visual`) pins the rendered shape and
its render probe (`e2e/visual/avatarShapeProbe.ts`) measures every resting avatar on the captured pages;
`avatarShape.contract.test.ts` pins the values; the frame geometry tests
(`packages/web/src/scene/frames/__tests__/frameBox.test.ts`) pin the frames to the same corner.

Stage-drawn rewards (frames, seat flairs, seat entrances, seat pets) are drawn live by the shared
Pixi stage only for a single live look: the appearance hero, the settings profile and the room's
profile card (`ResidentAvatarTile`), plus the bench the stills are baked from. Every grid that
scrolls (appearance, unlocks, shard exchange) and every pack card shows them as DOM stills through
`RewardStill` (`packages/web/src/features/product/components/RewardStill.tsx`), so a cell's art
scrolls, clips and stacks with the cell and its badges sit above it. Each still is a baked WebP
file (`assets/reward-thumbs`, `scripts/reward-thumbs/README.md`): a grid's first screen of cells
loads at once and the rest as they near the screen (`collectionCellLoading`, the one cell-loading rule
of the collection grids, «Images on a first visit»); a frame's file is the frame
alone, laid over the viewer's own avatar. A pulsing layer is baked at the moment it shows
(`LayerNode.stillAt`), so a mythic frame's still keeps its glow.

Role portraits (a role's art, never a user's avatar) render only through
`components/RolePortrait.tsx` (`RolePortrait`, sizes `md`, `lg`, `card`, `fill`, `cover` and
`reveal`), fed a `RolePortraitImage` from the game's `getRolePortrait` (512px); the identity
reveal's dealt card alone is fed the game's `getRevealCardPortrait` (1024px,
`assets/reveal/portrait`, the same identities as the line art). `cover` crops an opaque picture to
the caller's box, for a game that sets `portraitIsPicture` and feeds its own card art (猜猜我是谁,
320px). `--size-role-portrait-card` is the portrait's width on a role card. Its sheet is locked (`SHARED_COMPONENT_CLASSES`). Web production code draws no native `<img>`
(`react/forbid-elements`) except in the files registered in `IMAGE_OWNERS` (`eslint.config.mjs`),
each with what it draws. A failed load is a warning in the `Asset` log
(`logRolePortraitFailure`, shared with the reveal card face), with no substitute image.

## 动效

Motion is timed by purpose, from `packages/web/src/theme/tokens.css`:

| Token                     | Value  | For                                                                                                         |
| ------------------------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| `--duration-instant`      | 0ms    | A press taking effect (the release takes `--duration-fast`)                                                 |
| `--duration-fast`         | 100ms  | A press releasing, hover feedback; a dialog or sheet leaving                                                |
| `--duration-base`         | 200ms  | Small state changes (switch, chip), a dialog or sheet entering, entrances up to about 240ms, progress fills |
| `--duration-slow`         | 300ms  | Larger entrances, a page push, reveals, emphasis (a shake, a toast)                                         |
| `--duration-loop`         | 800ms  | One cycle of a spinner, typing dots, a cursor, a short pulse                                                |
| `--duration-loop-slow`    | 1500ms | One cycle of a breath, a skeleton, an indeterminate bar, a guiding arrow                                    |
| `--duration-loop-reduced` | 6000ms | A busy indicator's cycle under reduced motion                                                               |
| `--motion-stagger`        | 120ms  | The step between siblings entering in turn (`sibling-index()`)                                              |

A sequence with its own rhythm keeps its own values under a name of its purpose (the gacha
reveals by rarity, the draw key's shimmer, the equalizer bars). A duration a script also times
has one source in `packages/web/src/theme/motion.ts`, which `applyMotionTokens` publishes as a
custom property (the dice cup's shake). The raw scale
(`--duration-100` …) is read only by `tokens.css`.

Every dialog exit has its own keyframes (`app-dialog-fade-out`, `app-dialog-pop-out`,
`app-dialog-slide-down`, `app-dialog-slide-out-end` in `AppDialog.css`), never the entrance in
reverse: the presence machine keeps a closing surface mounted only while an animation other than
its entrance runs. Every overlay shell (`DecisionDialog`, `AlertDialog`, `PickerSheet`,
`InfoSheet`, `PanelDialog`, the role cards, the gacha results) is controlled: the caller passes
`open`, the shell calls `onClose` at once on a close request, and Ark's presence
(`lazyMount unmountOnExit`) plays the exit before it unmounts the content. A caller that shows
data keeps the last value through the exit with `useOverlayContent` (`components/useOverlayContent.ts`:
`open` is the value being non-null, `content` the held value, `onExitComplete` drops it), so
closing, confirming and a phase moving on all play the same exit. The identity reveal holds the
revealed identity and seat through its exit with `useRevealHold`
(`features/room/components/identityReveal/useRevealHold.ts`).

Reduced motion follows Modern Web Guidance (`motion`): no global `animation-duration: 0.01ms`.
Colour, background and shadow transitions always run. Movement (transform, translate, scale,
rotate), entrances, emphasis and decorative loops run only inside
`@media (prefers-reduced-motion: no-preference)`; under reduced motion a dialog fades in place
instead of moving. Busy indicators never stop: the spinner and the indeterminate bar slow to
`--duration-loop-reduced`. A progress fill slides by `translate` on a full-width bar, never by
animating `width`.

Stylelint keeps the scale: no `transition*` or `animation*` declaration carries a time unit
(`declaration-property-unit-allowed-list`), and only `tokens.css` reads the raw scale
(`declaration-property-value-disallowed-list`).

### Page changes

A forward page change pushes: the new page slides in from the right edge over the whole viewport
while the leaving page moves 30% to the left under `--color-overlay`, both on an opaque
`--color-background`, `--duration-slow`, `ease-out` (`app/pageTransition.css`, the only sheet that styles view
transitions, with its keyframes `motion-page-push` / `motion-page-recede`). Under reduced motion the new
page fades in (`motion-fade-in`) and the leaving page does not move.

- **One boundary.** `AppContent` (`app/AppRoot.tsx`) renders the one `<ViewTransition name="page">`
  around the one page frame (`pageFrame`). The router subscription `recordPageTransitions`
  (`app/pageTransition.ts`) tags a PUSH whose page identity changes with the `page-forward`
  transition type; `pageUpdateFor` lets only the commit that shows that history entry animate.
  Nothing else starts a page transition: a component never calls `addTransitionType` or
  `document.startViewTransition`.
- **What does not push.** Back (POP, including the system back gesture), REPLACE, a search or
  optional-param change on the same page, a `flushSync` navigation, and every route whose handle
  says `page: { transition: 'none' }` (the room and its subpages, `/admin`). A never-pushing page
  renders its frame beside the boundary, so its commits never wait for images under it.
- **A page is its route plus its stack step.** A route that stacks steps by a search param names
  it (`page: { stackParam: 'step' }`, the configuration's board picker and rules); each step push
  is a page push, and the page below stays mounted and hidden.
- **The leaving page stays where it was seen.** `pinLeavingPage` holds the old snapshot at the
  viewport top the leaving frame had (the scroll restore has already moved the new frame to its
  top); the group itself never morphs.
- **Toasts and the assistant bubble** carry their own `view-transition-name` and do not move with
  the page.
- **Images on a first visit.** React holds a transition commit inside a `<ViewTransition>` until
  the eager images it inserts have loaded, up to 800ms, so a pushed page may show an eager image
  only once it is cached. Each pushed page's first-screen images are its entry images: the
  destination exports them (`gachaPageEntryImages`, `gamePickerEntryImages`,
  `settingsPageEntryImages`, `appearancePageEntryImages`, `unlocksPageEntryImages`,
  `shardExchangePageEntryImages`) with a `useWarm…` hook, and every page that links there warms
  them through the shared `useWarmImages` (`utils/useWarmImages.ts`, low fetch priority, same CORS
  mode as the page's `<img>`), so the push starts at once. A warmed responsive image passes its
  `srcset` and `sizes` (`ResponsiveImage`, `utils/corsImage.ts`), so the warmed candidate is the one
  the page picks. The game picker's entry page warms both tiers' shelves
  (`gamePickerTierEntryImages`), and a guide shelf the covers of the guides it opens.
  During creation, warm just the opened box's guide when its actions appear
  (`useWarmGamePickerGuides`). The gacha page's pack cover is drawn ahead (`upcomingPackLook`): the
  page shows it on its stack and retires it once mounted (`useStackLook`), so the page rendered next
  draws and warms the following visit's cover. The opening is not a push: it shows the pack in the
  stack's look, already loaded, and warms the next pack of a run while one is on screen; the
  stack's next look is drawn once the opened pack is confirmed and warmed at once. The
  collection grids (appearance, unlocks, shard exchange) show their first fifteen cells
  eagerly on every tab, avatars and reward stills alike (`features/product/collectionGrid.ts`:
  three columns and at most five rows at 390px); each page opens on its avatar tab, so only those
  avatars are entry images;
  their linking pages warm those from the cached user stats and make no request for them. Every
  other image on a pushed page loads with `loading="lazy"`, which React does not wait for: the
  later grid cells and every role portrait of a guide, including the first one, which sits on the
  first screen at 390px and appears once it loads. `app/__tests__/pageEntryImages.contract.test.tsx`
  renders every pushed route, waits until it shows its entry images (or, without any, its loaded
  content), and fails on an eager image outside them, on a new pushed route with no entry, and on a
  linking page that does not warm or show them. Still waiting up to 800ms: a cold start before the
  warm-up finishes, and the back link of a page opened directly, which replaces it with a parent
  page that nothing has warmed.
- **Known behaviour.** Tapping the same link again while that first-visit commit is held adds a
  history entry per tap (two extra taps, two extra entries) and the push of the held commit is
  dropped; tapping another link while it is held navigates there. During the 300ms push the
  page takes no taps; the system back gesture still works.
- **Focus.** Every page change asks for focus (`features/navigation/pageFocus.ts`): the new page's
  title (`ScreenHeader`'s `h1`, `HomePage`'s `main`, `RouteErrorPage`'s `h1`, all through
  `pageTitleRef`) takes it when it mounts visible, or at commit when it is already mounted. Back
  down a step stack, the key that opened the step takes it again. That key is taken from the click
  itself, never from `document.activeElement`: iOS Safari and the WeChat web view do not focus a
  tapped button. A route whose handle says `page: { title: false }` asks for nothing. A screen that
  is both a page and a dialog step renders `ScreenHeader` only as a page; the dialog containers
  (`AppDialog`, `BottomSheet`, `PanelDialog`) cannot import it (`no-restricted-imports`).

## Components

- Reuse the shared `Button` variants for actions, `ScreenHeader` for screen navigation and the
  four overlay purpose components ([浮层](#浮层)) for overlays.
- Keep shared `Button` and `IconButton` actions in the same ink and paper palette; use semantic
  color and size to express action priority rather than switching back to a heavier key. At most
  one filled `primary` per view; quieter actions are `secondary`, `outline` or `text`, and an entry
  to a destructive step is `danger-outline` (red text and border, unfilled) whose final answer is a
  `DecisionDialog`. A link drawn as a key is `ButtonLink`; content that is itself the press target
  (a sortable heading, a metric, a row identity) is `Pressable`, or `PressableLink` when it goes to
  another page; a row of a pick or page list is
  `OptionRow`.
- See [按键](#按键) for which key draws which press and where a native `<button>` is allowed.
- **Structure for screen readers.** A section takes its structure from the heading that opens it
  (`SectionHeading`: its level comes from where it is placed, `tier` is the look) and carries no
  name: a named `<section>` or a `role="region"` is a landmark, a last resort (ESLint
  `LANDMARK_SELECTORS`); content without a heading that still needs a name is a named
  `role="group"`. The exception is a focusable scroll container, which needs a name. A page title
  and a dialog's or sheet's title are both h1: the shared `AppDialog.Title`/`AppDrawer.Title`
  render an h1, one level for every dialog, the identity reveal included, and name the surface
  (`aria-labelledby`). A sheet's title is `SheetTitle`, drawn by the sheet's header or by content
  that draws its own heading row; a mounted `SheetTitle` registers with its sheet, which then drops
  its `aria-label`, so only a surface with no visible title (the room menu, a player's profile card,
  the media viewer) is named by its `aria-label`. Two titles in one sheet fail fast. A `SectionHeading` or `PlacedHeading` (a heading drawn with
  its own face) takes its level from where it is placed, not from its caller: a page's groups open
  at h2, and so do a dialog's or sheet's, since `AppDialog.Content`/`AppDrawer.Content` place their
  content in `HeadingsInSurface` whether or not the title is visible. A part that draws its own h2
  title (a panel subpage, a settings card) wraps its content in `HeadingsUnderTitle`, and a group
  nested under a group heading wraps in `NestedHeadings`, so a shared part reused under different
  titles (the stats panels) keeps its outline. A literal `<h2>`–`<h6>` is an ESLint error
  (`LITERAL_HEADING_SELECTORS`); a placed heading is styled by its class, never by an element
  selector its placement may change.
- **Loading.** A loading or submitting indicator is a progress bar, never a live region: the shared
  `Spinner` is a native indeterminate `<progress>`, and a loading line that draws an indicator
  labels it (`IndeterminateProgressBar labelledBy`); a loading line without one is plain text. A
  key in flight keeps its own name (its label, or its `aria-label`); `aria-disabled` stops a second
  press and `aria-busy` adds the wait where a screen reader supports it. A spinner inside it is
  `Spinner inKey`, hidden from assistive technology, since a progress bar's name would join the
  key's name; it sits beside the label, never in its place. An indicator drawn by child elements
  (`IndeterminateProgressBar`'s sweep, the assistant's typing dots, the admin skeleton) is an ARIA
  `progressbar` without a value, which the guidance accepts beside a native `<progress>` for an
  indeterminate state.
- **Icon tiles.** A grid of entries anchors each entry with `IconMedallion`
  (`components/IconMedallion.tsx`): one icon on a round tint, muted for an entry that cannot be
  used now. It is the one icon anchor of a tile, read by the rules page's quick-start nodes (an
  information card) and by `IconTile` (`components/IconTile.tsx`), the one interactive tile: a
  `Pressable` (or a `PressableLink` for a tile that goes to another page, `to`) around the shared
  card face (`components/CardFace.css`, deeper than an information
  card per Surface roles) with a medallion and a label, `stacked` and `inline` in the room menu and
  `tall` along the bottom of Home, where the dice, sealed pack and letter are printed directly
  on paper without a medallion. For room tiles the tint is the primary; a category
  of entries the player tells apart from the rest takes its own category token (`colors.ts`, AA
  against its own a12 tint), and the other entries keep the primary. A destructive entry is never
  a tile: it is a full-width `danger-outline` key, last and set apart from the tiles.
- **Ranking.** `RoomRanking` is the only player ranking in a room. Its title is a `SectionHeading`,
  so its level comes from where it is placed. Rows arrive already ranked (competition ranking, ties
  share a rank) and carry the seated player's avatar from the room roster. Every row is one strip
  on the board: rank number, square avatar, name with an optional tag (`Badge` muted) and a 「你」
  badge (`Badge` self) on the viewer's own row, an optional detail line, then the numbers. Names
  and tags wrap, and a round's two numbers move together to the next line when necessary. The
  first-ranked rows take the primary tint; the viewer's row carries a vermilion margin
  mark. `kind` selects one of three uses: `round` (this round's points as a success pill, `+0`
  transparent, before the running total; the caller names both columns, 「本轮｜总分」 or
  「本张｜总分」), `standings` (one value column, no champion) and `final` (every rank-1 row merged
  into one champion banner on solid primary — trophy beside the portraits, 「冠军」, 「你」
  if the viewer is a champion, 「并列第 1」 when
  shared, the detail only for a sole champion — unless everyone ties for first, the rest as strips).
  Games pass data, never layout switches: value text, detail line and tag. The rank is an image
  with a name; avatar pictures are decorative. Ranking math lives in `rankByScore`; a game never
  sorts inside the component. Self follows the roster's authenticated occupant, not the acting
  seat during takeover. Standings, finals and reviews share grouped point text; numeric points
  only scale the bar and never replace the supplied unit (cards or penalties).
- **Answer banner.** The answer of a drawing round is `DrawingAnswerBanner`
  (`features/drawing/components/`), shared by every drawing game: on solid primary, the label, the
  answer at hero size, who drew it and who got it — a count over the guessers (`tally`) or one pill
  per guesser (`named`, no line when nobody got it) — beside a 4:3 thumbnail the game draws, with
  its own loading and failure states. The thumbnail opens fullscreen through `ExpandableImage` only
  while there is an image to open. Reactions fly over the whole banner. `layout="stamp"` (the
  Drawbluff reveal) draws the same content as a paper card instead: the label a tilted stamp on its
  top, the answer full width, who drew it and the guessers (wrapping name tags)
  beside the tilted polaroid or above it. Stamps and photos participate in layout. Tilts
  are named unitless custom properties on the banner.
- **Expandable image.** A picture that opens fullscreen is `ExpandableImage`
  (`components/ExpandableImage.tsx`): the picture is the key (named 「…，全屏查看」), a corner mark
  in one of two sizes (`large` over a full-width picture, `small` on a thumbnail) shows it opens,
  and the shared `MediaViewer` shows it.
- **Content on primary.** A shared component that can sit on a solid primary surface marks that
  surface `data-surface="primary"`; components drawn inside (reaction counts) switch to the
  inverse text colour under it instead of taking a colour prop.
- **Drawing reactions.** `DrawingReactionChips` (`features/drawing/components/`) is the only
  flower/egg/tomato chip group. Every chip shows the gift and is named 「送X」 for assistive
  technology. Use the same watercolor paintings on keys, in flight and beside totals. `compact`
  puts the caption below the painting, `regular` beside it. Neither drops the painting.
  A chip's text and name stay the same after sending: a sent reaction shows `aria-pressed` and
  a vermilion circle, and every key is disabled; no rule or feedback sentence goes beside the
  chips. Each chip carries its reaction's `Chip` hue (flower success, egg warning,
  tomato error): at rest the chip is neutral; disabled, the sent chip keeps its
  hue at full strength and every other chip lies flat (no fill, edge, shadow or texture, muted),
  which is also how all three look to a viewer who cannot react. The game owns who may react, the command and the
  recipient. `DrawingReactionPicker` pairs the three paintings with the latest guesses below
  the canvas, sharing a line only when needed for height and the entry is still readable.
- **Artist caption.** The row naming who drew the picture on screen (brush, seat dot, name,
  the game's suffix such as 「的画」, an optional trailing slot for compact reaction chips) is
  `DrawingArtistCaption` (`features/drawing/components/`). The caption takes its natural height:
  the name wraps and the trailing slot can move below. It heads a picture card: inset by a small
  space and ruled off from the picture below. Whether the row shows belongs to the caller.
- **Reaction counts.** Read-only reaction totals render through `DrawingReactionCountList`
  (`features/drawing/components/`), in one of two closed looks: `icon` (icon and count, the name
  for assistive technology only) inside a ranking cell, `labeled` (icon, name and count, all
  visible) as a standalone summary line.
- **Room menu.** One grid of `MENU_TRACKS` equal tracks, laid out by the model (`layoutRoomMenu`
  in `features/room/model/RoomMenu.ts`), never per screen or per game. A line holds at most
  `MENU_TILES_PER_LINE` tiles, fewer when its longest label needs the width at the 390px sheet
  (`LABEL_UNITS_FOR_TILES`), so at the default text size no label breaks; no line leaves
  an empty cell: small sections share a line in menu order, each under its own `SectionHeading`,
  and the tiles of a line share its width evenly, so tiles on one line are one size (CSS subgrid),
  their icons level at the top. A section with a titled sub-group, several groups or more tiles
  than a line starts its own lines. A tile alone on its line lays its icon beside its label at a
  list row's height; tiles sharing a line stack the icon over the label. The menu sits on the
  sheet's own surface, inside the shared sheet body (`PickerSheet`'s `body`, the one
  `BottomSheetBody`), and scrolls there. Tiles are tinted by section: 本局 `categoryRound`, 主持
  `categoryHost`, 手册 and 房间 the primary. The danger section is recognised by its id, never by its
  position, and `buildRoomMenu` always puts it last (pinned by `RoomMenu.test.ts`).
- **Folding.** Content folded behind a label is `Disclosure` (`components/Disclosure.tsx`), the only
  file that renders the native `details`/`summary` (`react/forbid-elements` in `eslint.config.mjs`);
  the element owns the keyboard and the find-in-page reveal, and the open state unless the call
  site keeps it (`open` with `onOpenChange` on the header variant) because it must outlive the fold
  (cards unmounted by a tab switch or a closed sheet). Its variant follows
  where the fold sits: `ruled` for a run of folds in reading content (marker before the label, an
  optional gist, an ink underline in the side or warning tone); `panel` for a fold in a panel or a game stage
  (展开/收起 right after the label, an optional tail keeps the folded text's last lines while closed); `link` for a fold at the foot of a card
  that reads as the card's own text link (a chevron right after the label that turns, no state word,
  label and chevron in the required team tone's ink); `header` for a card or a section whose head is composed content (a chevron on the
  head's first line, the head's later lines at the fold's full width, the head given the open
  state); `plain` for a dense workspace or a form section (the platform marker). Folds where only
  one may be open at a time share a native exclusive group (`name` on the header variant), unless
  the call site keeps the open state, which then holds one open fold at most itself (the board
  cards). A call site frames or places a fold from its own wrapper element
  and never styles the fold's classes; a wrapper that follows the open state reads the native
  attribute (`:has(> [open])`) or the state it keeps itself.
- **Stage countdown.** A countdown shown as a timer chip renders only through `StageTimerChip`
  (`features/room/components/StageTimerChip.tsx`), in the information bar and in the gallery
  heading alike; countdown sentences in copy (settle notices such as `formatSettleCountdown`
  text) are out of scope.
- **Waiting card.** A stage card whose only content is a waiting status (icon, title, optional
  detail, own-entry status, retry, keep-online reminder) renders through `RoomWaitingCard`
  (`features/room/components/RoomWaitingCard.tsx`); a game does not build its own. Waiting
  screens that keep showing game content (words, references, drawings) are out of scope.
  The `inline` variant is the footer's centred line once the viewer's entry is in, beside a
  ReadyToggle or alone where the footer has none (画里有话's 「答案已交：X」「已投：X」).
  A success card's icon and title read in the success ink; a failure's detail in the error ink.
  The keep-online reminder's icon placement is a closed choice per game (`icon-inline` before
  the text, `icon-above` on its own line); the reminder text itself is the one shared literal.
  Changing its props updates every caller in the same change.
- **Viewer notice.** The line a non-host reads while the host drives a shared reveal (「等待房主继续」,
  「全员正在观看同一本画册」) renders through `RoomViewerNotice`
  (`features/room/components/RoomViewerNotice.tsx`): people icon and secondary text, centred, no
  card, no live region. Other secondary lines (a replay fallback notice) are not viewer notices.
- A key that keeps its own expand state (`aria-expanded`) is forbidden outside the
  `EXPAND_STATE_OWNERS` registry in `eslint.config.mjs` (`react/forbid-dom-props`,
  `react/forbid-component-props`), each entry naming the one shared key of its file allowed to
  carry it and the reason. Two kinds belong there: a popup
  trigger (it opens a sheet or a dialog, nothing folds), and a structural exception, where the
  native pair cannot express the fold: the head row carries other interactive controls (a summary
  holds no interactive content), or the content cannot sit inside the element that would be the
  `details` (a table row expanding into the next row).
- **Rules.** Every game's rules are data in its `rules.ts` (`defineGameRules`, fail-fast at module
  load with the game id), drawn by `GameRules`: a 快速上手 tab (goal, the four-stage loop, identity
  cards) and a 完整规则 tab, plus 本局 for a room's live configuration; the route page
  (`createRulesGuideScreen`) shows the cover, the room dialog does not. A game without rounds or a
  winner (the toolbox) has no 快速上手. Numbers in rules copy come from engine constants, written
  as Chinese numerals through `formatChineseNumeral` / `formatChineseCount` where the sentence
  needs them. A loop stage's note is written as its phrases, each at most four CJK characters wide, which
  `defineGameRules` checks (`FLOW_PHRASE_MAX_EM`); a stage title is at most three characters
  (`FLOW_TITLE_MAX_EM`). Keep phrases together when they fit. The loop spans the stages it
  repeats. When the content box cannot hold the row, stack the stages and name the return
  target from `loopFrom` instead of relying on its horizontal position.
  Each perspective row declares `[kind, label, text]`: `goal` circles an outcome, `action`
  checks a task, `knowledge` and `condition` add marginal facts, `skill` marks an ability
  and `caution` separates a risk. Write one focal phrase per perspective and the key
  decisions in full rules as `{ before?, focus, after? }`, not a duplicate of the sentence.
  Read the assembled sentence in order, including qualifiers, limits and exceptions.
  Leave supporting rows as plain text. Never infer a kind by matching a translated label.
- **Density.** A dense workspace sets `--density: compact` on its root (the admin console does;
  `tokens.css` declares the default `regular`). Button, IconButton, Tabs/SegmentedChoice,
  TextField and Chip answer through `@container style(--density: compact)`: keys md 36px, sm 32px,
  the primary key medium weight, quiet keys normal weight on the surface with the light shadow
  (texture kept, see Consistency). On a coarse pointer sm keys, icon keys and chips floor at 36px,
  so neighbours a `--space-small` gap apart never share a target. Overlays render on the body and
  keep the regular density.
- **Cell layout.** A row of dense cells too narrow for its labels beside their icons sets
  `--cell-layout: stacked` on its cells (`tokens.css` declares the default `inline`); a
  `Button cell="dense"` answers through `@container style(--cell-layout: stacked)` with its icon
  over its secondary-size label. Each lookup cell responds to its own available inline size after gaps and insets.
  Lookup keys always stack the icon above the label in individual light ink frames.
  Use caption text below 3.875rem and allow wrapping.
- **Touch target.** On a coarse pointer every `Button` and `IconButton` drawn shorter or narrower
  than 44px (sm and xs at the regular density, every compact key) keeps a 44px target through an
  invisible `::before` centred on it (`Button.css`); the look is unchanged. A regular sm key is
  32px, so its target reaches 6px past it: stacked or wrapped sm keys sit at least a
  `--space-medium` gap apart. A key that replaces a 44px control takes `md`, not `sm`. A `Chip`
  drawn shorter than 44px (`size="sm"`, 32px, for chips that share a row with other content;
  every compact chip) keeps its 44px target the same way (`Chip.css`).
- **Choosing among values.** A choice on a phone never scrolls sideways in a single row: every
  value is in view or one tap away.
  - A main switch of the screen with at most four short values that share a 390px row is a
    `SegmentedChoice` or a segmented `TabList` (equal widths, wrapping labels): every value in
    view, one tap away.
  - A list whose length is not fixed (values the user adds), that can pass six values, or whose
    labels are long is a drop-down, at the end of the title or label it controls: `OptionSelect`
    beside a title that already names it (a card heading), `LabeledSelect` as a row of its own
    with a visible label (`components/Select.tsx`). A drop-down is the shared `Select`: its trigger
    shows the picked value in the field skin and opens a `PickerSheet` that lists every option in
    one grouped card, the picked one checked; picking closes the sheet. The trigger keeps one
    width, its longest label, so picking never moves the row. `Select` is for a value that is
    always one of its loaded options; a filter whose value comes from the URL or whose options
    load on opening keeps its own trigger over `PickerSheet` and `OptionRow`. In a panel, a
    drop-down that picks what the whole page shows sits in the fixed tab row
    (`PanelDialogSelectBar`).
  - A secondary filter under a main switch that would need more than one row is a drop-down too,
    so the main switch stays the one thing seen first.
  - A shared filter takes one look for every screen that uses it: when any of them needs a
    drop-down, all of them use the drop-down, so the same filter never changes shape between
    screens.
  - A grid of chips is only for values that must all stay spread out side by side because
    comparing them is the screen's main task.
  - Player-facing content categories (guides, stats, announcements and collections) use
    `variant="seal"`. Wrap short sets; scroll the variable announcement list so the fixed
    row leaves room for the content. Round selectors and mode switches are not categories.
  - A sideways-scrolling `TabList layout="scroll"` switches between panels; it is not a way to pick
    a value.
- The home page is one column in four tiers, each lighter than the one above: the create card (a
  picture card that takes the remaining height, its single portrait drawn from the same pool as
  pack covers across all production games, picked on the
  page load's first render of the home page, kept for the rest of the load, and never the same as
  the last one shown, printed on paper without a background illustration), the framed join key,
  the recent-room row and the tiles (party tools, card packs with their unopened count,
  announcements with an unread dot). Print 「推理 · 绘画 · 聚会」 and the current number of
  create-picker games in a seal on the same create key. Mark the join key with a vermilion
  gate and ink arrow; only the dialog shows digit fields. The recent-room row is one card face in three states: a
  skeleton while sign-in loads (`aria-busy`, `inert` and `aria-hidden` together, still under
  reduced motion, a system grey under forced colours, never dimmed), a
  ruled empty row that is not a key, or 「回到 <code>」 with the game's cover and name, which checks
  the room through `checkRecentRoom` before entering; a second card 「全部 N」 opens the recent-room
  sheet when there is more than one room. While sign-in loads, every key that needs it is dimmed
  by the one disabled opacity. Keep the room actions, game imagery, announcements and their
  interaction behavior intact.
- Configuration controls, room hierarchy and game-owned panels follow
  [room-shell-contract.md](room-shell-contract.md). Visual consistency includes loading, error,
  empty, disabled, selected and submitting states.
- Keyboard focus is visible through the global focus treatment; input focus retains its
  component-specific treatment.
- Component styles live in bundled CSS. In TSX (ESLint, UI drift lock section of
  `eslint.config.mjs`) an inline `style` is an object literal of `--custom` properties only,
  script sets only custom properties, `CSSProperties` objects and prop spreading onto DOM elements
  are rejected, and a page-writing package (Ark, Sentry, snapdom, Pixi, sonner) is imported only
  in its adapter file (`no-restricted-imports`).

## 历史对局

The personal records page pairs a game-cover picker with 累计统计 and 历史对局 on the same paper.
The werewolf breakdown shows the eligible total and each camp's portrait, count and share; the
small room profile retains its compact bars. Only a registered account opens personal records.
The match history (`features/account/MatchHistory.tsx`, `MatchCard.tsx`, `MatchDetail.tsx`) reads
like a stack of result cards. What each game records and how it is worded is the game's
`matchResult` (`games/model/MatchResult.ts`); the page only lays it out.

- **Card.** One card face (`CardFace.css`, `data-standalone`) per match, the whole card one
  key. Left: the seat's role art on its side's tint, or the game's cover when the game has no role
  art, with the seat number in a pine stamp. Art that is a whole picture rather than a cut-out
  figure (`portraitIsPicture`) fills the slot like a cover. Middle: the headline (the role; else the
  outcome, the score or the first count the game records) and a row of facts (the side as a
  `Badge` in its tone, the other counts, the player count, 「练习局」). Right: the result stamp
  over the date; a game that records no outcome shows the date on two lines and a chevron.
- **Side and outcome never share a colour.** A side paints in its own tone (werewolf camps,
  `good`/`evil`, `teamA`/`teamB`). An outcome is a word and a shape in a hue no side uses: win is
  filled primary, loss a muted outline, draw a warning outline.
- **Recent form.** For a game that records outcomes, a primary card above the list counts the
  first page's outcomes (at most ten) and shows one cell per match. Games with whole-picture
  portraits cap each illustrated cell at a card's art width. Loading more never changes it.
- **Table.** Open the table as a `page` in `PanelOrSubpage`, preserving the list and its loaded pages.
  Use the panoramic art, not the square thumbnail, for both the game picker and the table banner.
  The banner says who won (「X获胜」, 「平局」); a game without an outcome names the game
  and the player count and lists each side's head count. Seats follow in one block per side, the
  winners first, three a row; a block whose last row would hold one seat alone runs four a row.
  Each seat shows its avatar with the seat number (vermilion for the viewer) and the role art on its corner,
  the full name and the role in its side's ink. The player whose history is open is outlined
  (`aria-current`).
- **Empty.** The game's cover and 「还没有{游戏}对局」, nothing more.
- **Entry.** The player profile opens the history from a text link at the end of the game's
  heading row; the history is read only when it opens.

## 按键

Every press on a page is drawn by the shared key family; the page never restarts a key skin. The
head of a fold is not a family key: it is the native `summary` that only `Disclosure` renders
(see **Folding** above).

- **Actions** are `Button` (variants and the one-primary rule above); a link drawn as a key is
  `ButtonLink`; an icon-only key is `IconButton` (`active` for a toggled state), and an icon-only
  main action (a composer's send) is `IconButton variant="primary"`, the same fill as Button's
  `primary`. A key with a visible word stays a `Button`.
- **A suggestion** (a quick question offered above a composer) is an action `Chip` (no `pressed`):
  it stays below the composer in weight and wraps so the full prompt is visible before sending.
- **A choice among few** (a filter, a round, a role to mark) is `Chip` with `pressed`.
- **One action row is one family and one size.** Keys that sit side by side as a card's actions
  (a suggestion's like, withdraw and adopt) are all `Button` of the same `size`, so they share a
  height and a corner; a toggle among them (a like) is `Button variant="secondary"` with `pressed`
  (`aria-pressed`, the one pressed look in `Button.css`), not a `Chip` beside the buttons.
- **A card, tile or row that is itself the target** (a game cover, a recent room, a picker cell, a
  ballot) is `Pressable` around the page's own face (a white interactive card takes the shared
  `card-face` class from `components/CardFace.css` for its edge, fill, texture, shadow and press): the page's CSS draws the face as a `span`
  child with its own class (`.face` below stands for it) and reads the key's state through it
  (`:disabled > .face`, `[aria-pressed='true'] > .face`, `[aria-checked='true'] > .face`); its
  press reaches the face through `pressFeedback="face"` (`data-press="face"`, see **Press** below),
  never through the face's own `:active` (a keyboard Space press would not reach it). Pressable carries the semantics
  (`disabled`, `aria-*`, `role="radio"`, `data-testid`), the focus ring and the press feedback:
  its own dimming, or, when the face draws its press, `pressFeedback="face"` so the user sees one
  feedback and not two. Its ring is the global one; `focusRing="inset"` draws it inside a target
  that fills a clipping frame (the pictionary drawing) and `focusRing="inverse"` draws the light
  ring on a dark surface (the dice felt). `fill` stretches the press and its face to the
  container's full height and width (a key in an equal-height grid cell). The face never sets
  `cursor`, resets a native button or draws its own `:focus-visible`.
- **A pointer shortcut that moves focus to another text field without dropping the keyboard** (a
  switcher under a compact keyboard layout) is `FieldShortcut`: a label bound to the target field
  whose press never takes focus. It is not a key and not focusable; keyboard and screen-reader
  users reach the target field itself, so a row of shortcuts is `aria-hidden`.
- **A row of a pick or page list** is `OptionRow`; a voting picture card is `ChoiceCard`; one or
  several of a few pictured options are `OptionTiles`, a grid of native check boxes whose whole tile
  is the label.
- **Keys come in two kinds** (`components/keyPress.ts`). A _submit key_
  (`SubmitKey {key, label, action, ask?}`) starts async work: `action` returns a promise, and
  `ask(run)` is an optional question asked first (a confirmation, a prompt, a file picker) whose
  answer calls `run`; the work then runs on the key, busy there, its failure presented there. An
  _open key_ (`onClick`) opens a dialog, a page or a step and starts no work. It does not read
  its group: its spec (`KeySpec` open branch) carries no group and no look, so its group's work
  never dims it; an open key that edits a draft sits in that draft's `DraftFieldset` and freezes
  with it (below). The one `look` a key component takes with an `onClick` is the look
  `useSubmitKey` resolved for a submit key whose press the renderer routes (review, not types,
  keeps it so). A key that cannot be used for a business reason is
  `disabled`; one that must keep its focus and say why takes `aria-disabled` and an open key that
  explains (`{...(ready ? { submit } : { onClick: explain })}`).
- **A submit key's in-flight state belongs to its key group, not to the key or a page flag**
  (`components/keyGroup.tsx`). A group's flight is its own state: set at the press, cleared when
  the work settles. It is not a React Action (`startTransition` / `useOptimistic`): React batches
  every ongoing Transition together, so one group's long work would keep every other group busy.
  The owners: each page's `useKeyGroup(scope)` for its own requests (`{ heldBy }`
  holds the group while work it did not start runs, such as the page's own fetch), the room's
  command submission for the room's commands (`RoomShellModel.commands`; while a command of the room
  group is in flight, every submit key in that group waits; the commands outside it are listed
  below), and admin `CursorPager`, whose query transition projects through the same table
  (`keyLookOf`, it builds no group). Every group is built with `keyGroupOf`, so `lookOf` and
  `holds` mean the same in every group. Besides its name and the press-time `running()` /
  `start()` that `pressSubmitKey` uses, a group is read through two questions: `lookOf(key)` (the
  look table below) and `holds(hold)`, whether work it holds for runs (`'any'`, or only while one
  of the listed keys runs). `KeyGroupProvider` puts the group above its keys; every key component (`Button`,
  `IconButton`, `Pressable`, `Chip`, `ChoiceCard`, the `DialogKeys` row) takes `submit={key}` and
  reads its group from context, the way `useFormStatus` reads its form, so no layer hands a key an
  in-flight flag; outside a provider it fails fast (`keyGroup.test`, 「fails fast when a submit key
  or a draft renders outside a group」). A surface that is not a key reads the enclosing
  group with `useGroupHold(user, hold)` (it fails fast outside a provider too).
- **How a submit key looks is one table** (`group.lookOf(key)` → `KeyLook` busy / held / idle,
  drawn by `busyKeyAttributes`). Busy, its own work runs: `aria-busy` and `aria-disabled`, never
  native `disabled` (focus and the screen-reader position stay on it), presses swallowed,
  including the click a form's Enter dispatches; a busy key ignores its business `disabled` (a
  send key whose draft its work just emptied keeps its focus until the work ends); it keeps the
  disabled look and gets no new spinner (an existing spinner or 「发送中…」 label stays, read from
  `lookOf(key).busy`). Held, another key's work runs: natively `disabled`. A room key is resolved
  once, where it is drawn, by `resolveRoomKeyState` (`features/room/model/roomKeyState.ts`): a game
  declares only `RoomKeyPress` — `open`, `submit` (`commandSubmitKey(key, label, submit)`, which
  hands the key to the command as its `actionKey`) or `blocked` with its own reason — and a held
  room key stays `aria-disabled` with the in-flight reason. A renderer that routes a submit key's
  press itself (the action zone's armed confirmation, the identity card's 知道了 unlocked by its
  entrance) reads it with `useSubmitKey` and passes that look with its own `onClick`.
- **Pressing goes through one entry.** Every key component presses a submit key through
  `pressSubmitKey(group, key)` (`resolveSubmitKey`), which starts and logs the work
  (started, settled with its duration, rejected); a rejected press frees the group for a retry and
  the press presents its own failure; a press that reaches a group already in flight bypassed the
  key components and is a program error, logged with scope and key and thrown. A page form binds
  submission with `keys.form(key)`: `onSubmit` goes on the `<form>` and its `type="submit"` key
  carries the same `submit`. Editable room tasks use `SubmissionControls` instead: only the
  completion key submits, not Enter in the field. A gesture surface that is not a
  key calls `pressSubmitKey` itself: the WeChat entry's automatic attempt in its mount effect
  (`WechatLoginEntry`), and two choices that submit on change inside a `DraftFieldset` that freezes
  them while the room group runs: the decrypto encryptor drop-down (`DecryptoTeamSetup`) and the
  猜猜我是谁 lobby packs (`ForeheadLobbyThemes`).
- **A draft freezes with its work.** The fields a submit key sends sit in `DraftFieldset` (a
  `<fieldset disabled>` named by its visually hidden `<legend>`), which reads the group from
  context and freezes while the group runs, or only while one of `submittedBy` runs when only some
  keys submit it (the appearance grid, whose upload cell keeps focus while its upload runs). The
  submit key sits outside it so its focus stays. An open key that edits the draft from elsewhere
  (清空, 重置, a board pill, an intro card's 加入板子, a room question's 取消, a form's 取消) sits in a
  `DraftFieldset` of its own and freezes the same way; there is no third kind of key. An open key
  that only opens a step, a page or a dialog stays pressable (a login step, 修改密码, 返回登录).
  A text field the room's dice count, a pictionary answer or a drawbluff answer edits stays
  focusable read-only (`readOnly`, from `holds('any')`) while its command runs: freezing it closes
  the phone keyboard.
- **A dialog that waits for its work declares it.** `DecisionDialog` and `PickerSheet` take
  `heldBy` (a `GroupHold`, read from the enclosing group); a `PanelDialog`, a `PanelSubpage` and
  a draft declared with `useDeclareUnsavedChanges` pass `unsavedChanges.isSubmitting` as the
  owning group's `holds(hold)` (the owner may sit outside any provider: the feedback tab, the
  password form).
  While held, the close key stays visible and draws held (dimmed, natively disabled: the look
  table's held), the backdrop, Escape and a drag down do nothing (a sheet's drag is snapped back and
  its dismissal dropped with a debug log, `BottomSheet`), a pushed step's back key is held, and the
  dismiss key is held, so the dialog stays to show the answer of the request it sent (`'any'`, or
  the keys whose work belongs to it: a user's grant, a feedback or reply send). A close key is
  always visible on a dialog that has one (Modern Web Guidance `platform-controls-dismiss-dialog`);
  while held it waits like any other key of the group. Without a hold its close never waits. The
  dialogs that declare it are the ones that already could not be left mid-request on main: the
  room pick list, the seat confirmation, the room, werewolf and toolbox settings, the game rules,
  the admin user grant, the word-submission action and the agent edit and detail panels, and the
  drafts main declared (the feedback form, the password form).
- **The group read outside a key, registered.** Besides keys, `DraftFieldset` and dialogs, these
  read a group, each for its reason: the room seat board dims while a room command runs
  (`RoomSeatBoard`), the step seats freeze as the step answer's draft (`useStepInteraction`), the
  undercover pick ends when a command starts (main's behaviour), the toolbox auto-join and dice
  dialog wait out the room's work, the pictionary drawing and answer freeze as a draft (the answer
  read-only, above), the drawbluff answer is read-only (above) and the drawbluff drawing freezes
  while its submission runs (the canvas's `isEnabled` and the toolbar's `disabled`, from
  `holds('any')`: the canvas is not a form field a `DraftFieldset` can freeze), the profile card
  holds while its seat key runs (`PlayerProfileCard`), the
  gacha pool tabs lock while a pack opens (`GachaPage`), the maintenance and admin login keys read
  正在检查… / 正在验证… while the page's own read runs (`heldBy`), and admin `CursorPager` projects
  its query transition. A new reader is registered here with its reason.
- **A key's multi-step submission stays in the room group.** A key whose work is a command
  followed by local work (rendering, an upload: the drawbluff drawing) calls `submitSequence`
  synchronously from its action; the room's group holds until the whole work settles, each step's
  failure is presented once by its own label, and the page writes no in-flight state of its own.
- **Room commands outside the room group, registered.** A room command sent through the room
  submission (`useRoomCommandSubmission`, by a room key or by stage work such as a night step)
  runs in the room's group. Every room command sent around it, as of this change, is listed
  below, each with its reason. They are found with
  `grep -rniE "(session|link)\.dispatch\(" packages/web/src --include=*.ts --include=*.tsx`
  (excluding tests): every hit other than the room submission's own (`useReadyRoomSession`) and the
  seat-command contexts (`useRoomSeatCommands`: 移出, 离座, 清空座位 and 填充机器人 run through the
  room submission; taking or moving a seat is below) is one of these. A new one is registered here
  with its reason.
  - Sent by a key or a dialog, in that page's own group or flight:
    - The drawguess guess (`DrawGuessRoomScreen`): its send key is in the composer's own group
      (`useKeyGroup('猜词')`): a guess is sent unrecorded (`durable: false`) with its own 2-second
      throttle, and a throttled transport answer is told as a notice (猜得太快了), which the room
      submission cannot present (it presents every transport failure as an error,
      `RoomCommandSubmitOptions.onRejection` reaches decisions only). Its input stays editable
      while a guess is sent (freezing it closes the phone keyboard); its send key is busy.
    - Taking or moving a seat: the request is the seat controller's own single flight
      (`useRoomSeatController`, through the roster's seat commands). Its confirmation dialog has
      its own group (`useKeyGroup('入座确认')`) that draws 确定 busy and keeps the dialog open
      (`heldBy`); the seat board dims from the controller's `seatConfirmation.isSubmitting` in the
      shell model. While a seat request runs the room's submit keys are not held, but the modal
      confirmation covers them. Moving seat requests into the room submission is a separate
      change.
    - The settings saves: room settings (`useGameConfigScreenState`, `useKeyGroup('房间设置')`),
      toolbox settings (`ToolboxConfigScreen`, `useKeyGroup('房间设置')`), the werewolf board
      (`useConfigScreenState`, `useKeyGroup('板子配置')`) and the game rules
      (`useGameRulesSubmission`, `useKeyGroup('游戏规则')`). Each is a modal panel over the room
      that waits for its save (`unsavedChanges.isSubmitting`, the group's `holds('any')`).
    - The account pages' room writes (routes of their own, outside the room screen), through the
      active room's link (`LinkRoomAccountCapability`): the profile sync after a save
      (`syncActiveRoomProfile`, from the appearance page's `useKeyGroup('形象')` keys and the
      account page's `useKeyGroup('账户')` keys) and leaving the seat before switching accounts
      (the account page's 切换账号).
    - The drawguess canvas (`useDrawGuessStrokeSync`): strokes from the drawing gesture and the
      drawing toolbar's undo and clear are sent optimistically and never wait (the canvas shows
      them at once; a failure is presented).
    - The 猜猜我是谁 marks (`useForeheadMarks`): crossing a candidate out or putting it back shows
      at once and the seat's whole list is sent behind it (`durable: false`), one command at a
      time, a newer list replacing one still waiting. A list the room did not take falls back to
      the room's; one that never arrived is presented. 恢复全部排除 in the room menu sends the
      same command.
  - Sent by a stage effect, not a key:
    - The room audio acknowledgement (`useRoomAudioOrchestration`), when a narration batch ends.
    - The drawguess drawing upload reservation (`DrawGuessRoomScreen`), while the drawer has no
      reservation yet.
    - The pictionary auto-submission at a deadline (`usePictionaryAutoSubmission`).
    - The story relay auto-submission at a deadline (`useStoryRelayAutoSubmission`).
- An alert's key (`AlertKey`, `showAlert` / `confirmAction` / `showPrompt`) is synchronous by type
  and closes the alert at once, so no alert holds a request (`no-misused-promises` rejects an async
  answer); an alert that confirms a submit key is that key's `ask`. A room's in-zone question
  (`useZoneConfirmation`) is not a confirmation of another key: its answer key is the submit key.
  A shared surface that runs a caller's work takes a `SubmitKey` (`LoadingScreen`'s `retryKey`,
  a picker's confirm key), never a bare callback plus a busy flag. `LoadingScreen`'s `onReload` is
  an open key instead: a document reload has nothing to await, and the screen takes either
  `retryKey` or `onReload`, never both. A page does not hand-write
  `disabled={isSubmitting}`, `aria-disabled` plus an early return, or `onClick={() => void
work()}` (review); ESLint rejects only a voided call in an `on*` attribute or an `on*`/`handle*`
  handler (navigation exempt); a voided call elsewhere is left to review. A `Pressable` face reads busy
  with unavailable: `:is(:disabled, [aria-busy='true'][aria-disabled='true']) > .face`.
- **Press.** One sheet draws every press: `components/press.css` is the only stylesheet that
  selects `:active` or `[data-press]` and writes the private `--_press-*` properties. A key's
  element carries `data-press` (`face` when a Pressable's face draws the press, `opacity` when the
  key only dims: the seat tile); every key class is listed once in `components/pressKeys.mjs`,
  and Stylelint (`stylelint.config.mjs`) rejects `:active` and `[data-press]` anywhere else, a
  class named for a press state, and any rule of a listed key other than its base rule setting
  what paints or moves it (background, colour, shadow, opacity, filter, transition, animation,
  transform, translate, scale, insets, block margins); no hover rule moves anything. The base rule alone paints, `var(--_press-X, var(--rest-X))`, and moves by
  `translate: 0 calc(var(--rest-lift) + var(--_press-lift))`; state rules set only `--rest-*`
  (rest) and `--press-*` (pressed). The press is instant (`--duration-instant`) and the release
  takes `--duration-fast`. A key lists its sink as `translate var(--_press-motion) ease-out`:
  `--_press-motion` is 0s under reduced motion, so the press keeps its colour and nothing moves.
- **Pressed looks are schemes.** Every pressed fill and ink a key may name is a scheme in
  `theme/pressColors.ts` (`PRESS_SCHEMES`), published with the palette in the one colour
  stylesheet (`theme/colorTokenSheet.ts`) as `--press-<scheme>-fill`,
  `--press-<scheme>-ink` and, for a scheme with grey content, `--press-<scheme>-{muted,secondary}-grey`.
  A key's `--press-fill` and `--press-ink` name the same scheme. A solid key presses one
  `STATE_LAYER_PRESSED` layer over its fill; a clear key presses the same layer of its ink over
  its ground. A raised key sinks by `--press-depth`; a secondary, ghost, outline or lookup-bar key
  keeps its fill and sinks 2px with a 1px `--field-border` inner edge and an inset shadow
  (`--surface-button-shadow-pressed-recessed`). Every key sinks, never scales. A Badge that
  presses changes colour only; a tab changes colour only and its selection is the Ark
  `Tabs.Indicator`, which slides between tabs (`Tabs.css`).
- **Content keeps its contrast pressed.** Content inside a key reads its colour by family:
  `var(--_press-<family>-ink, var(--color-<token>))` for `muted`, `secondary`, `primary`,
  `warning`, `success`, `error`, `text` (a hue already at its dark step) and `tone` (a hue set
  through a variable, with `--press-tone-ink` beside it). A key with grey content names its
  scheme's grey steps (`--press-grey-muted`, `--press-grey-secondary`). A key with no ink of its
  own (Disclosure `plain`, IconButton `plain`) takes its ink from where it is placed. A key whose
  face is a picture (a game box) darkens through `brightness(var(--_press-dim))` on the picture,
  so its printed type darkens with its ground. The press
  contract (`packages/web/src/__tests__/press.contract.test.ts`) computes every scheme on every
  ground, the action-zone tiers, every colour inside every key read from the stylesheets and the
  JSX, and every call site of an inherited-ink key on the ground registered there; a pair that
  is AA at rest and falls under it pressed fails, and so does an unclassified colour or an
  unregistered call site.
- A native `<button>` or a `role="button"` element is rejected in production TSX
  (`react/forbid-elements`, `no-restricted-syntax`) except in the files registered with a reason
  in `BUTTON_PRIMITIVES` in `eslint.config.mjs`, file by file: the shared key components
  themselves (Button, IconButton, Pressable, Chip, ChoiceCard, OptionRow), the few shared
  composites whose native key is part of their own skin (pressable Badge, GameSettings radios,
  NumPad, the TextField reveal toggle), and the game
  surfaces whose key is the artwork (seat tiles, pick rows, track cells, the drawing
  toolbar, the role reveal stage, the Spotmatch card symbols, the AI bubble handle, the config role
  chip). Stylelint rejects a `button` element selector everywhere.

## 浮层

Overlays are chosen by purpose, not by looks: what the user does in it decides the component.
Pages use only these four (and the alert queue, `showAlert` / `confirmAction`, which draws a
decision card). On a phone (below 600px) only a decision that must be answered or cannot be undone,
and a public announcement the whole table watches, is a centred card; every other overlay is a
bottom sheet. The three sheets share one shell, `BottomSheet`, on Ark UI's
drawer (`@ark-ui/react/drawer`, adapted in `AppDialog.tsx` as `AppDrawer`); `AppDialog` is imported
only by the shells and the registered class 5 exceptions (`DIALOG_PRIMITIVES` in
`packages/web/src/components/dialogParts.mjs`), `BottomSheet` only by the sheets (`SHEET_HOSTS`). ESLint rejects a page
importing `BottomSheet` or `AppDialog`, either Ark package outside `AppDialog.tsx`, and any native
`<dialog>`.

**Deciding test.** Must the user answer before going on, is it irreversible, or does the whole
table watch it at once? → class 1. Choosing among options? → class 2. Reading and closing? →
class 3. Long content, tabs or a form? → class 4.

| Class    | Component        | Use for                                                                                                                                         | Shape below 600px                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Way out                                                                                                                                                                             |
| -------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Decide | `DecisionDialog` | confirm, a choice that cannot be undone, a private result to acknowledge, a short form (sign in, join), a public announcement (`actions: auto`) | centred card; an icon title is centred with its mark (Material 3 dialog)                                                                                                                                                                                                                                                                                                                                                                                                                                               | `actions` is required: `keys` (`DialogKeys`), `form` (submit inside the form) or `auto` (ends on its own, with a `reason`)                                                          |
| 2 Pick   | `PickerSheet`    | pick one or several, filter, a drop-down's options (`Select`)                                                                                   | bottom sheet as tall as its content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | backdrop, Escape, a drag down; optional `confirm` row drawn by `DialogKeys`                                                                                                         |
| 3 Look   | `InfoSheet`      | an explanation, a roster, a ranking, a profile, a vote tally                                                                                    | bottom sheet as tall as its content; `height="expandable"` for a long table                                                                                                                                                                                                                                                                                                                                                                                                                                            | backdrop, Escape, a drag down, the close key; no confirm key                                                                                                                        |
| 4 Panel  | `PanelDialog`    | long scrolling content, tabs, a form                                                                                                            | bottom sheet with a fixed heading, a fixed tab row for tabs that split the whole panel (`PanelDialogTabBar`; tabs of one section stay in place as `TabList scope="section"`) or for the drop-down picking what the whole panel shows (`PanelDialogSelectBar`) and an optional fixed footer; `height` is required: `fit` (short), `expandable` (long content: opens at three quarters of the screen, dragged up to full height) or `full` (a form or an editor: full height only, its footer pinned to the bottom edge) | the close key, backdrop, Escape, a drag down; with unsaved edits each asks 「放弃修改？」 first (`unsavedChanges`, any height); `onClose: null` (no way out) only as a centred card |

**Heights.** A `page` drill-down takes over the phone screen with a back key and centered title;
inside a panel it pushes a subpage instead. A sheet's `full` height stops under the page's header band (`--size-sheet-full`), so the
room stays in view above it; an `expandable` sheet rests at three quarters of the screen (under a
heading and a tab row, half a phone screen leaves too little body) and keeps its heading and footer
on screen at both snap points. The grabber and the content drag the sheet between its snap points
or down to close (zag's drawer; a scrolled list scrolls first). A form or an editor is `full`.
A bottom sheet is always closable: a sheet with no way out (`onClose: null`, a required step) is a
centred card (`presentation="centered"`), and a docked sheet without `onClose` throws, since zag would
still let it be dragged and leave it stranded halfway.

**Unsaved edits, at any height.** What a close would lose is declared, never inferred from the
height. A panel passes `unsavedChanges: { isDirty, isSubmitting }` (or `null` when nothing is
unsaved: no input, or every edit kept as it is made — notes, the music settings); content deep in the
body declares its own draft to the panel it renders in with `useDeclareUnsavedChanges` (the feedback
form of 「公告与反馈」, the password form of the user settings; on a page it declares nothing); a
`PanelSubpage` passes its own. The panel combines them in one registry: with edits anywhere in it, the
close key, backdrop, Escape and a drag each ask 「放弃修改？」 as a decision card
(`closeUnlessUnsaved`). While any save runs the sheet is held: its close key stays visible and
draws held, and the backdrop, Escape and a drag do nothing (`BottomSheet` `held`); `isSubmitting` is
the save's key group answering `holds(...)` (see [按键](#按键)). A sheet whose close may be refused
settles back where it was after a slow drag; a flick down asks to close. A closing backdrop keeps
taking presses while it fades, so a second tap never reaches the page beneath.

**One page across entries.** When a panel or pushed step presents a screen, use `pageTitle`
for the screen heading scale. The shell owns Back or Close. Put the same trailing controls
in `ScreenHeader` on the page and `PanelHeaderActions` inside a panel or step. Keep search
and filter state with the content, not with the shell. A screen that already insets its
rows marks its direct body root `panel-page-content` so it owns the horizontal gutter once;
ordinary forms and reading columns use the panel gutter. The same available width and text
size must yield the same cards and column count. Keep touch targets intact as text grows.

**One sheet, never two.** A panel never opens a second panel over itself: a step of its flow is a
`PanelSubpage` pushed in the same sheet (the board picker and the rules step of the werewolf room
settings, a board's strategy from the board picker). The pushed pages form a stack ordered by the
tree, not by mount order: each subpage renders in the body of the page below it, one per page (a
second subpage pushed from the same page throws), so a page and the subpage in its body may mount
together. Mounting it pushes it; it shows a back key, its title, its own tab row
(`PanelDialogTabBar` in its body lands there), its body and its footer, while the pages under it stay
mounted (their drafts are kept); Back and Escape return one page (asking first for its unsaved
edits), focus goes back to the control that opened it (to the uncovered page's back key when no
control on it did), and the panel's close still closes the whole panel. Content opened both from a page and from inside a panel (a board's strategy, the toolbox
identity setup) is a `PanelOrSubpage`: a panel on a page, a subpage in a panel. A `PanelDialog`
rendered inside another panel's body throws, and ESLint rejects a hand-made dialog element
(`role="dialog"`, `role="alertdialog"`, `aria-modal` on a DOM element).

**A dialog's last row is `DialogKeys`** (`DecisionDialog`, `AlertDialog`, `PickerSheet`): at most one
filled key (`confirm`, primary or danger) and one quiet way out (`dismiss`, a ghost key drawn before
it), one size per row, by type. A row with only the way out is text-sized and centred. Equal answers
(approve / oppose, the policy cards) are `ChoiceCard`s in the body, never keys; a dialog with no
keys states `auto` with its reason. While a key's press runs the other key is held; a key whose
press the caller's own group runs passes its `KeyPress` through `pressDialogKey`, and a dialog
whose step is a form's submission (its onSubmit does the work) is a `kind: 'submit'` row
(`submitDialogKey(form, state)`; an alert never submits a form); a rejected press
is logged and the dialog stays open for a retry.
A look sheet's own seat action (the profile card's 离座 / 移出座位) holds the sheet the same way:
while it runs its key is busy and the close key, backdrop and Escape are held (`InfoSheet held`);
success closes the card, a rejection keeps it open for a retry.

**Class 5, registered exceptions** (each a surface no class draws; listed in `DIALOG_PRIMITIVES`):
the identity card (`IdentityRevealDialog`, one component for every game). Its entry is one of three:
`first`, the own identity's fixed sequence that cannot be skipped and ends only on 知道了;
`review`, the same dwell frame reopened without the sequence; and `intro`, a role's introduction (a
board role, the room's role preview, the config screen, the encyclopedia, the fibking public view,
the toolbox identity), the same dwell frame with no line art, fading in once its scene has decoded,
closed by 关闭 or Escape. An introduction's keys are 关闭 (outlined) first, then AI 攻略 where a chat is
mounted, then 加入板子 / 移出板子 on the config screen, the one filled key; a variant switch sits in the
information area. The card colours nothing by faction: the faction is a separate fact.
The physical card and deck share a grid cell and a deal origin. The adjacent information
can grow taller than the card. When there is too little room for readable labels, the facts
flow below the centred pile, which then defines the deal origin. Short descriptions take only their own height; long ones
scroll within the skill box. When the composition outgrows the screen the whole scene scrolls,
including the keys, without shrinking the text or scaling the card. The gacha
results, `MediaViewer`, the assistant window (one shared window for every
game with an assistant), and the drawing colour panel.

**The assistant seal** is available in every ready game room, including party tools.
Spectators and unseated hosts can ask about rules and public play. Only a seated viewer can use
their own private information, never a controlled seat's. Changing between those perspectives
ends the current request and switches to a separate conversation, including saved history.
The paper seal starts and resets near the bottom right. A tap opens the shared reading panel
with the public phase, illustrated questions and a pinned composer. Render replies at full width without repeated artwork or speaker headings. Keep the sender accessible to screen readers. Below the latest settled answer, reuse up to
six illustrated questions as compact horizontal keys. Use spare space above the keys to place
them near the composer for short answers. For long answers they scroll with the conversation,
never covering the answer or scrolling past it. Keep the larger illustrations on the welcome
screen. Remove follow-ups as soon as the next question is sent.
Drag the seal or use the arrow keys; each user retains their own position and visibility settings. The room
menu always opens the same window without adding a sixth lookup key. Its settings offer left,
right, reset and hide/restore. Its only bound is the screen's safe area;
no other surface (the action zone, the keyboard, a sheet) moves it.

**Errors and notices.** Can the user carry on without reading it — the screen stays as it was and
the action can be retried in place, or the app retries itself? → a toast (`toast` from
`components/AppToaster.tsx`, the only importer of sonner; an error through `showErrorToast` or
`handleError`, whose default feedback is the toast, title above the message, 6 s,
`REASON_TOAST_DURATION_MS` in `components/AppToaster.tsx`). Something failed → `showErrorToast` (error tone); the app turned the
action down by its rules and nothing broke (locked, unavailable, too fast, invalid input) →
`showNoticeToast` (neutral info tone, same card and 6 s). The tone is the call's name; no caller
passes a colour. Must the user act before going on? → an alert through the alert queue
whose only key is that action (`showActionAlert`: 返回房间 when an edit went stale, 重新进入 when the
room's replies no longer make sense, 返回首页 when the server no longer has the room, decided once
by `presentRoomCommandFailure` for every failed room command, and by `presentRoomGone` for the
automatic-submission pipelines that throw `RoomGoneError`; a network failure stays a toast). A
failed room command's tone comes from the protocol fact behind it, never from its copy, in one
place (`features/room/link/roomCommandFailureTone.ts`): a rule answer from the server (a game
module's decision, or a platform rule code such as `seat_taken`, `not_host`) is a notice; no answer
(network, timeout, server error, rate limit, link cancelled) or a platform fault code
(`command_id_conflict`, actor-kind guards, pending effects) is an error; `no_state` and an
unavailable room are the 返回首页 alert. Every platform code is classified in
`PLATFORM_REASON_TONE` (`satisfies Record<PlatformRoomReason, …>` over the engine's
`PLATFORM_ROOM_REASONS`), so a new platform code does not compile until it is classified. A plain `feedback: 'alert'` stays
only where the alert is the screen's only way on. The toaster is one region (`containerAriaLabel`
通知, `aria-live="polite"`), a direct child of the body so an open modal dialog does not hide it from
assistive technology; it sits under the screen header (`--size-header-band`: `--size-header` plus the notch inset) so
the back key and room code stay visible, draws each toast as the theme's card (`AppToaster.css`,
semantic tokens only; `AppToaster.test.tsx` pins the text contrast at AA), pauses while hovered or
focused and gives every toast a 44px close key. A sign-in toasts 登录成功 only when its login request
sets `showSuccessOnLogin`, whichever method signed in (`settleSignedIn` in `LoginDialog.tsx` is the one
place it settles): a sign-in that carries on the caller's action (opening a dialog, entering a room,
going to the next page) stays silent, the action being the feedback; switch account and session
expiry outside a `RequireUser` page set it. A page that scrolls the document under the sticky
`ScreenHeader` gets `scroll-padding-top: var(--size-header-band)` on the root from
`ScreenHeader.css`, so focus and in-page scrolling stop below the header (WCAG 2.4.11).

**Arrival notices.** A notice raised from background work — a push, a poll or an automatic request
the user did not start on this screen (the daily login reward, a settlement's level-up or reward) —
uses `toast.arrival`. It waits in the host's queue while a modal dialog is open or the page's focus
request is pending, and surfaces after one deferred render once neither holds, so it never lands
behind a dialog, in a dialog handover, or while focus moves to a new page's title. Direct feedback
and status notices (a sign-in error, 等待连接恢复) surface at once and never use it. The category is
the caller's meaning, which lint cannot tell: every new notice raised from a background callback
uses `toast.arrival`. Open modals register through `AppDialog.Root` / `AppDrawer.Root`
(`components/modalPresence.ts`); every `DecisionDialog` and root names itself with `logName` (the
component name, followed by `「…」` with its title or kind when one component shows different
content, e.g. `BottomSheet「本局配置」`), so debug logs identify what held a notice. The 猜猜我是谁
turn keys read the same registry: a turn can open under a dialog, and they start taking presses
0.4 s after nothing covers them. A session change drops the waiting notices.

**A command waiting for the link.** A room command sent while the room link is not live is held and
goes out by itself once the link is live (`CommandOutbox`); the key that sent it stays busy. One
host tells the user why: `HeldCommandNoticeHost` (`features/room/link`, mounted in `AppRoot`) shows
the toast 等待连接恢复 with the held command's label once the wait outlasts
`HELD_COMMAND_NOTICE_DELAY_MS`, updates that one toast when another command joins the wait, and
takes it down when nothing is held. It is a toast because the toaster is the only surface no overlay
covers: the identity card covers the room's connection bar. Do not show a command's
wait anywhere else (a key's label, a banner in a dialog), and do not shorten the delay to make the
toast appear on every return to the foreground: a resync ends inside it.

**Counter-examples.** A pick drawn as a centred card with confirm and cancel is class 2, not 1. A
look sheet with a 知道了 key besides its close key has two exits for one action: drop the key. A
confirmation squeezed into an `InfoSheet`'s content is a decision: ask through `confirmAction`. A
decision that must stay centred (the Avalon quest card, the MVP and review-access picks)
stays class 1 even though it lists seats.

Use 390×844 as the player design reference. [Representative checks](game-ui-mock-design.md#mobile-ui-quality-gate) are not additional design breakpoints. Size to available container space, including split view and foldable segments; keep focus, selections, drafts and active tasks when the window changes. Keep essential controls clear of a physical hinge. A wide screenshot is not evidence of hinge support.

**Window classes.** A window is classed by `theme/windowClass.ts`, the one copy: compact below
600px wide, expanded from 840px (Material 3), and compact-height below 480px. Every viewport media
query, `matchMedia` query and script comparison of a viewport measure with a constant uses these
constants. Two lint rules hold this. Stylelint `media-feature-name-value-allowed-list`
(`stylelint.config.mjs`) allows a viewport `width`/`height` media feature only at a window class or
at a content threshold registered for that one stylesheet with its reason
(`WINDOW_MEDIA_THRESHOLDS`). ESLint (`eslint.config.mjs` `VIEWPORT_READ`) lets only
`theme/windowClass.ts` read the viewport (`innerWidth`, `innerHeight`, `outerWidth`, `outerHeight`,
`visualViewport`, `screen`, `documentElement.clientWidth`/`clientHeight`, a size `matchMedia`
query); everything else reads it through `useViewportWidth`, `readWindowSize` or
`getVisualViewport` there. Neither rule follows a measured width into a comparison: a script
threshold is a named constant beside its reason, checked in review. A threshold of a component's
own width is a container query, not a viewport one; no Stylelint rule checks container query
values.

### Query container sizing

The parent allocates space; a query adapts the **descendants** to that space. With `inline-size`
containment, text does not give the container an intrinsic width. Use block flow, a stretched
Flex or Grid item, or an explicit track. A `size` container also needs a block size from its
parent. Check the entire chain, including wrappers in dialogs, drawers and pushed subpages.

- Auto inline margins cancel cross-axis stretching in a column. A centered reading column like
  `GameRules` takes `inline-size: 100%`, `max-inline-size: var(--size-max-content-width)` and
  `margin-inline: auto`. A reading cap limits long lines; a fixed or minimum device width can
  overflow a narrower parent. Do not force full width on siblings sharing a row.
- Give flexible text `min-inline-size: 0` or a `minmax(0, 1fr)` track. Let headings, instructions,
  labels and long terms wrap; move secondary actions or dates below before they squeeze the text
  into a vertical strip. Derive thresholds from the content and its type size, not screenshots.
- Do not set prose widths from JavaScript or special-case a game or device. Measurements for
  drawing, interaction coordinates, print export and priority summaries (the board's `+N` and
  the stage HUD) serve different purposes. A shortened preview must lead to the full text.

After visual approval, compare the rendered column and heading to the available content box,
excluding padding and scrollbars. Check both guide tabs and expanded content at narrow widths and
large type. A visible text node or a page without horizontal scroll does not prove the column fits.

### Room layout

**Current implementation, not a landscape decision.** In a split room with less than 480px of content height, the side action zone uses small
block padding. Its shadow and pinned row share those insets, keeping the first action clear
without shrinking the keys or the safe area.

**Room arrangement.** `features/room/hooks/useRoomLayout.ts` measures the space below the
room header or stage HUD, before a temporary keyboard inset. **Split** when two 300px panes fit
and stacking a 4:3 surface and two 44px control rows would exceed that space; **column**
otherwise. This is a layout budget, not a device or orientation check. Stylesheets read the decision
from `data-arrangement`, never from their own orientation query, and one DOM tree serves both, so a
rotation never remounts the room (a folded card, an in-flight key and the seat scene keep their
state).

- **Seat rooms (current implementation).** Column rooms dock the action zone below
  the board. Split rooms place information and actions beside it. `useRoomWholeUnitFit`
  allocates space on resize. In a short split column, reserve a whole-unit stop tall
  enough to scroll one complete player action row above the pinned lookup bar.
  Let the status heading end a scroll stop; keep instructions and records readable
  by scrolling, without shrinking type, keys or seats. These are implementation choices, not required geometry;
  see [room decisions](#room-decisions) for the acceptance criteria.
- **Split (canvas tasks).** A task frame with `body="canvas"` (`RoomTaskFrame`) sets the canvas at
  the frame's height on the inline-start side and the heading, an optional aside (the DrawGuess
  guess log) and the footer in the side column. Each canvas fits its box at 4:3
  (`features/drawing/components/DrawingFit`). The split arrangement is the only side-by-side
  room layout: in the column arrangement a canvas task is one column at any width, the canvas over its
  footer (DrawGuess: the latest two guesses and the log's count, opening the full log).
  Keep the prompt, painting and tools together. When width limits the painting, share the
  spare height above the group and below its tools; the submit key or composer stays pinned.
  When height limits it, shrink the sheet proportionally, never the controls or the type.
  The shared canvas column grows up to 960px. Text tasks stay in a 430px reading column
  unless a wider content cap is supplied. Games supply content, not window measurements.

For configuration access, follow [room decisions](#room-decisions).

A dialog answered with choice cards (a vote, a quest card, a policy) lays its body out with
`ChoiceDialogBody`: what the choice is about, then the cards, in the dialog's column; in a
compact-height window (below `WINDOW_COMPACT_MAX_HEIGHT`) the two stand side by side so the cards
stay in view whole above the pinned keys.

**Wide windows.** From 600px (the compact window class's end, read in `components/sheetSize.ts`
as `SHEET_DOCK_MAX_VIEWPORT` and asked through `isSheetDocked` with the one measure
`useViewportWidth`, also by the drawing toolbar's colour panel) a sheet
leaves the bottom edge and sits centred in the screen gutter as a card as tall as its content, all
corners rounded, no grabber and no drag, entering with the card's pop instead of the slide; the
placement follows the viewport on the same drawer, so a resize never remounts a form. CSS fills
the available width up to the reading cap (`PANEL_CARD_MAX_WIDTH` for a wide panel card, also
used by review export). A record's
details opened from a list (the admin user, agent and word details) pass `presentation="side"` and
dock full height against the inline-end edge from 840px (the expanded window class, `SIDE_PANEL_MIN_VIEWPORT`); a step the
room requires (the decrypto team setup, `onClose: null`), the admin agent form, and a panel whose
body has its own drag gesture (the word category manager's drag-to-reorder rows, where a docked
sheet's content drag would claim the same press) pass `presentation="centered"` and stay a card at
every width. Neither closes from the backdrop. Nested
overlays stack in the order they opened, whatever their placement (the last one opened is drawn
on top), close one layer at a time and return focus to the layer below.

## Do's and Don'ts

- Use the semantic color and size tokens instead of copying values into component styles.
  Stylelint (`pnpm run lint:css`) rejects raw colors, corners, z-index, spacing, type and shadows
  outside `tokens.css` and any custom property no stylesheet declares and the theme does not
  publish; `tokens.css` holds only `:root` definitions and an art stylesheet's
  selectors keep its prefix. Existing exceptions are recorded in `stylelint-suppressions.json`
  and `eslint-suppressions.json` and may only shrink.
- Keep actions, state and text readable on phones and in the WeChat mini-program web-view.
- Do not replace meaningful game art or faction semantics with decorative styling.
- Do not reintroduce gradients or colored side stripes merely as decoration.
