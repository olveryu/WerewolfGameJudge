# Grill: Reusable coordination and UI design

Date: 2026-12-25

## Intent

Reuse multi-task coordination across repositories without treating every task as a UI project.

## Constraints

Keep the main conversation usable. Respect resource limits and separate visual approval from delivery.

## Key decisions

- Decision: ship coordination in the repository and install it personally for other projects. Reason: other machines need a standalone checkout. Alternative: a personal-only dependency.
- Decision: use domain skills for their own sequencing and approval gates. Reason: coordination must not parallelize serial audits or replace behavioral checks. Alternative: duplicate coordination rules in every skill.
- Decision: use one UI design workflow for new and existing surfaces, scaled to the change. Reason: reuse and acceptance apply to both, but a new screen has no previous capture. Alternative: separate design and redesign skills.
- Decision: send short actionable events and retrieve details at handoff. Reason: routine messages crowd out decisions, but silence can leave dependencies blocked. Alternative: queue every update or none.
- Decision: treat mockups as design goals, not implementation contracts. Reason: even visible differences can preserve intent while respecting shared interactions, accessibility and required content. Alternative: add local exceptions solely to match the mockup.

## Out of scope

Approving screenshot baselines or shipping product changes.
