---
name: ui-design
description: Design, implement or verify new and existing UI, including 新游戏界面、页面设计、弹窗、公共组件、界面重构、逐屏实拍验收 and 按狼人杀流程改版. Scale down for minor copy or spacing changes. Not for initial bug diagnosis or routine baseline maintenance.
---

# Design and verify UI

Start with the [Web rules](../../../packages/web/AGENTS.md). For browser-platform
work consult `modern-web-guidance` first for technical guidance. A request for
mockups does not approve implementation. Run verification after implementation
without asking at each stage, respecting explicit holds.

## Calibrate the review

On entry or resume, before judging a screen or a failure:

1. Confirm the target checkout, revision and local changes. Identify the viewer,
   task and expected outcome. Check [design authority](../../../docs/DESIGN.md#design-authority),
   the applicable game decisions and [visual approvals](../../../packages/web/AGENTS.md#visual-approval).
   Separate confirmed intent from proposals. Flag conflicts before proceeding.
2. Use the [player design reference](../../../packages/web/AGENTS.md#choose-the-viewport)
   (390×844, default text) or the [admin criteria](../../../packages/web/AGENTS.md#admin-and-verification).
   Judge ordinary use first. Reflow and enlarged text must preserve access and
   state, not reproduce the same layout.
3. For test evidence, compare the [mobile quality gate](../../../docs/game-ui-mock-design.md#mobile-ui-quality-gate)
   with the actual job and case. Distinguish the [Playground sweep](../../../e2e/specs/playground.spec.ts),
   its [representative samples](../../../e2e/helpers/mobileCoverage.ts) and
   [weekly extras](../../../.github/workflows/e2e-single-spec.yml) from
   [functional journeys](../../../playwright.config.ts), [visual projects](../../../playwright.visual.config.ts)
   and individual spec overrides.
   A stress case can run in a PR without becoming a universal design target.
   Report what ran and what it proves: a lost action still blocks; a passing
   comparison grants no approval.

## Choose the scope

Identify the user's goal, who can act, the information they need and the expected result.
Compare the closest existing surface and reuse its controls, interactions and accessibility
patterns. Scale the work, not the approval requirements:

- **New game or flow:** start from confirmed requirements and map entry, configuration,
  interaction and outcome where applicable. Follow the
  [offline preview contract](../../../docs/game-ui-mock-design.md) for games.
  Use `new-game` only for a new game or unfinished integration.
  Use realistic fictional data and distinguish proposed behavior from confirmed rules.
  There is no requirement for a before screenshot of a screen that does not exist.
- **Redesign:** inventory current behavior, establish comparable before states and identify
  what is intended to change. Use the full workflow below for multi-screen work.
- **Page, feature or dialog:** focus on the entry point, local states, actions and return
  path. Show the proposed treatment in its parent context. Check cancellation, focus and
  errors where applicable. Use a short checklist instead of a full manifest.
- **Shared component:** identify consumers, compare variants in representative hosts and
  verify existing defaults alongside new states. Include long labels and constrained space.
- **Minor copy or spacing:** if the design is settled, use existing tokens and controls,
  check affected states and follow applicable copy and visual gates. Skip the full inventory,
  alternative mockups and comparison book. Escalate if behavior or shared defaults change.
- **Reported defect:** use `debug-issue` first. Apply the relevant scope only after approval
  to fix the diagnosed problem.

## Inventory real states

1. Trace available entry points, state projections and tests, or use the agreed flow for new UI. Include populated
   secondary views, open sections, overlays, selection, waiting, disabled and result states
   that change what a viewer can see or do. Do not infer coverage from a list of routes.
2. Keep a session manifest with one stable key per state. Record viewer and permissions,
   phase, fixture and player composition, content, selection, scroll and overlay state,
   viewport, design revision, production owner, evidence paths and disposition.
   Never copy secrets or private production data into fixtures.
3. Map each surface to an existing component, justified extension or game-specific need.
   Identify shared consumers before dividing work. For substantial independent workstreams,
   use [parallel-orchestration](../parallel-orchestration/SKILL.md) when permitted. Otherwise keep one writer per
   shared file and integrate changes in dependency order. The workflow also works solo.

## Establish the design

For new designs, compare proposed component treatments in context, then present realistic
mockups for approval before product implementation. For existing UI use approved captures
or, with permission, capture actual local interactions. Keep comparable content
and state between iterations. Label static DOM replays and mockups as proposals, not evidence
of working interactions. Show the complete requested set and distinguish proposed changes
from existing behavior. If approval is missing or contradictory, stop for a decision.

Preserve the approved originals and identify their revision. Record later approved exceptions
by state without rewriting history. On resume check the recorded scope against the current
implementation and latest decisions. Mark affected evidence stale after shared changes.

## Implement the approved batch

Apply the [design intent rule](../../../docs/DESIGN.md#reuse-in-game-mockups) before adding
a variant or changing an interaction. For example, a standard dialog may be visibly taller
than the mockup because it keeps required guidance and accessible controls. Keep it if the
hierarchy and actions still work. If it hides a required action, address that failure rather
than matching the mockup height. Explain the trade-off and seek approval before revising
an agreed design decision.

Review the batch for screenshot-only props, forced line breaks, offset overrides and duplicated
controls. Preserve necessary adaptations for real content, accessibility and safe areas.
Finish implementation before running nonvisual checks. Follow the
[repository checks](../../../AGENTS.md#verify-and-report) for the affected scope.

## Push readiness

[Calibrate the review](#calibrate-the-review) before interpreting [representative windows](../../../docs/game-ui-mock-design.md#mobile-ui-quality-gate). Review new design and differences, reusing matching evidence instead of manually repeating automated sizes. A resized browser cannot validate a physical hinge.

Map affected consumers, not just edited files. PR CI runs the full matrix. For diagnosis or active acceptance only, scope [optional local checks](../../../e2e/AGENTS.md#visual-preflight) as follows:

- Docs only: document checks. Internal only: affected behavior and engineering checks.
- Local copy/control: targeted browser journey and affected visual scenes.
- One game's UI: critical journeys, shared control states and that game's visual comparisons.
- Global fonts, theme, rendering changes or uncertain scope: full Docker comparison.
- Shared seats, dialogs or room layout: targeted functional journeys and cross-game captures.
  Trace seats through phases and rotation, progress through public
  and private actions, directories through lobby/stage/dialog, rankings through ties and review,
  controls through disabled, keyboard and enlarged text states. Playground cannot prove commits.
- Approved baseline only: reuse the complete reviewed candidate for the matching run and SHA.
  Targeted comparisons are diagnostic only.

Record [readiness](../../../.github/PULL_REQUEST_TEMPLATE.md) before push. Report known differences
and unrun checks without implying acceptance. Local visual evidence is not a push prerequisite.
Never waive required local checks, CI, design or baseline approval.

## Verify the result

[Calibrate the review](#calibrate-the-review) and apply [scene reuse and test admission](../../../e2e/AGENTS.md#test-admission) before selecting checks.
Follow [visual approval](../../../packages/web/AGENTS.md#visual-approval) for requested acceptance
or diagnosis, using CI evidence before repeating comparisons locally. Prefer
[UI Playground](../../../docs/game-ui-mock-design.md#本地预览与清单) for supported offline
scenes. Record catalogue links, viewer switches and missing cases. Mobile checks and local
interactions cannot prove server commits, persistence or reconnect, replace formal Docker
comparisons or authorize baseline updates.

1. Match the expected state before comparing images. A spectator and an authorized player are not
   interchangeable even if the dialogs look alike. Recapture mismatched states rather than
   changing the UI. Preserve raw images and record actual dimensions.
2. Compare every requested state side by side. Use overlays or differences to locate drift,
   not as an automatic verdict. Do not scale away mismatches. Inspect the end of long exports
   and distinguish missing content from an acceptable change in height.
3. Check actual actions, focus return, scrolling, text clipping and touch reachability without
   forced interaction. Finish with the required viewport and enlarged-text pass. A screenshot
   alone does not prove that an action works or that a restricted action is unavailable.
4. Classify each difference as a defect, approved exception, acceptable system variation or
   unresolved decision. Return defects with expected and observed evidence. Repair within
   scope and recheck affected states and shared consumers. Never relax assertions to pass.
5. For a capture set, reconcile expected and observed keys, rejecting duplicate, missing or stale captures.
   Review the evidence independently of completion messages. Report coverage, remaining
   differences, failed and unrun checks, and links to evidence. Keep original evidence when
   replacing a single state in the report.

Design changes, baseline acceptance and updates require explicit approval under the
[screenshot gate](../../../e2e/AGENTS.md#screenshot-gate). Do not treat browser acceptance
as authorization for either step or for publishing changes.
