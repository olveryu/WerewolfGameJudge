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
   Show that reference by default. Add regular adaptations only for material
   differences or real problems. Do not collect retired stress combinations.
3. For test evidence, compare the [mobile quality gate](../../../docs/game-ui-mock-design.md#mobile-ui-quality-gate)
   with the actual job and case. Distinguish the [Playground sweep](../../../e2e/specs/playground.spec.ts),
   its [representative samples](../../../e2e/helpers/mobileCoverage.ts) and
   [manual extras](../../../.github/workflows/e2e-single-spec.yml) from
   [functional journeys](../../../playwright.config.ts), [visual projects](../../../playwright.visual.config.ts)
   and individual spec overrides.
   Display categories never exempt formal differences from individual review and approval.
   Report what ran and what it proves: a lost action still blocks; a passing
   comparison grants no approval.

## Choose the scope

Reuse the closest surface's controls, interactions and accessibility patterns.
After development, show actual captures of affected states in [UI Playground](../../../docs/game-ui-mock-design.md#本地预览与清单)
for one user design confirmation. Label simulations and coverage gaps.
Scale the work, not the approval requirements:

- **Minor copy or spacing:** for a settled design, use existing tokens and controls,
  check affected states and apply copy and visual gates. Use
  [push readiness](#push-readiness) for check scope, without a full inventory,
  mockups or comparison book. Escalate if behavior or shared defaults change.
- **Reported defect:** use `debug-issue` first. Apply the relevant scope only after approval
  to fix the diagnosed problem.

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

## Inventory real states

1. Trace entry points, projections and tests or the agreed new flow. Routes alone
   miss populated subviews, expanded sections, overlays, selections, waiting,
   disabled and result states.
2. Keep one stable key per state in the session manifest. Record viewer, permissions,
   phase, fixture, players, content, selection, scroll, overlay, viewport, design revision,
   production owner, evidence paths and disposition. Never use secrets or private production data.
3. Map each surface to a component, justified extension or game-specific need.
   Identify consumers before [dividing authorized independent work](../parallel-orchestration/SKILL.md).
   Keep one writer per shared file and integrate in dependency order.

## Establish the design

For redesigns, follow [Reuse in game mockups](../../../docs/DESIGN.md#reuse-in-game-mockups)
before presenting a proposal. Show the current screen first, then the production
reference beside the Playground proposal. State what is reused and what changes.
If a required component or asset is unavailable, report the gap rather than presenting
a substitute as a high-fidelity design.

For new designs, compare proposed component treatments in context. If the task explicitly
requires mock approval, respect that hold. For existing UI use approved captures
or, with permission, capture actual local interactions. Keep comparable content
and state between iterations. Label static DOM replays and mockups as proposals, not evidence
of working interactions. Show the complete requested set and distinguish proposed changes
from existing behavior. If approval is missing or contradictory, stop for a decision.

Preserve the approved originals and identify their revision. Record later approved exceptions
by state without rewriting history. On resume check the recorded scope against the current
implementation and latest decisions.

Reassess evidence by impact after both local and shared changes. Even a local spacing
change can invalidate a capture. Trace shared changes to affected consumers. Earlier
captures of affected states can show the before state or approved intent, not the new
result. Reuse matching evidence for unaffected states. This does not require local
captures for every change or authorize baseline updates.

## Implement the agreed scope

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

[Calibrate the review](#calibrate-the-review). Review new design and differences,
not every automated size. Reuse matching evidence. Resizing cannot prove hinge support.

Map consumers, not just edited files. Ready PR CI runs the full matrix. For diagnosis
or active acceptance, use [Visual Preview CI](../../../docs/game-ui-mock-design.md#visual-preview-ci)
to choose evidence for the affected scope:

- Docs only: document checks. Internal only: affected behavior and engineering checks.
- Local copy/control: targeted browser journey and affected visual scenes.
- One game's UI: critical journeys, shared control states and that game's visual comparisons.
- Global fonts, theme, rendering changes or uncertain scope: full comparison.
- Shared seats, dialogs or room layout: targeted functional journeys and cross-game captures.
  Trace seats through phases and rotation, progress through public
  and private actions, directories through lobby/stage/dialog, rankings through ties and review,
  controls through disabled and keyboard states. Playground cannot prove commits.

Record the confirmed scope and capture revision. Register fixed game scenes in Playground only.
Use its actual viewer and scene for both lossless PNGs and CI recapture; thumbnails and reports
are not capture sources. Preserve distinct live flows. Reproduce known failures on the exact fixture first.
For intentional changes reuse the existing branch and check for same-revision evidence or runs.
By default generate candidates in GitHub Actions after authorized push (`Full`, `update=true`).
Review each difference in [Playground CI review](../../../docs/game-ui-mock-design.md#本地预览与清单)
and import only accepted files. Use the offline report as a backup. Do not probe Docker unless
local rendering or diagnostics are explicitly requested. Follow
[PR delivery](../../../docs/game-ui-mock-design.md#pr-交付) and include the acceptance summary
in the [PR template](../../../.github/PULL_REQUEST_TEMPLATE.md). Report blockers immediately.

## Verify the result

[Calibrate the review](#calibrate-the-review) and apply [test admission](../../../e2e/AGENTS.md#test-admission).
Record Playground links, viewer switches and gaps. Local interactions and mobile checks cannot
prove server commits, persistence or reconnect, or replace CI comparisons.

1. Match the expected state before comparing images. A spectator and an authorized player are not
   interchangeable even if the dialogs look alike. Recapture mismatched states rather than
   changing the UI. Preserve raw images and record actual dimensions.
2. Compare every requested state side by side. Use overlays or differences to locate drift,
   not as an automatic verdict. Do not scale away mismatches. Inspect the end of long exports
   and distinguish missing content from an acceptable change in height.
3. Check actual actions, focus return, scrolling, text clipping and touch reachability without
   forced interaction. Check applicable ordinary adaptations. A screenshot
   alone does not prove that an action works or that a restricted action is unavailable.
4. Classify each difference as a defect, approved exception, acceptable system variation or
   unresolved decision. Return defects with expected and observed evidence. Repair within
   scope and recheck affected states and shared consumers. Never relax assertions to pass.
5. For a capture set, reconcile expected and observed keys, rejecting duplicate, missing or stale captures.
   Review the evidence independently of completion messages. Report coverage, remaining
   differences, failed and unrun checks, and links to evidence. Keep original evidence when
   replacing a single state in the report.

Under the [screenshot gate](../../../e2e/AGENTS.md#screenshot-gate), accept only differences
that clearly match the confirmed design, without another user approval per image. Escalate
exceptions. Neither design confirmation nor review grants permission to publish.
