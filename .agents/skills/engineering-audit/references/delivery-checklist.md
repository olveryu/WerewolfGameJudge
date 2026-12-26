# Delivery checks

These are procedural checks, not repository enforcement. Stop on missing evidence. A hold overrides previously granted merge permission.

For a strictly [read-only assessment](../SKILL.md#close-a-read-only-assessment), use `--close-assessment CODE` after the report, follow-up and scheduled retrospective instead of implementation delivery below. Never switch an implementation to read-only to clear a hold.

- [ ] Verified baseline, actual implementation and every incoming ledger ID. Main-chat initial response includes engineering judgments, alternatives and acceptance criteria before implementation.
- [ ] Findings have explicit dispositions. Reproduce before claiming a defect. Include a counterexample and a positive control when meaningful. A change to a gate preserves or improves its original protection.
- [ ] For each changed proposal, show the new path executes, retired paths have no live callers, and retained exceptions, negative tests and historical records are intentional. Recheck permissions, recovery, fixtures, generated output, bilingual docs and skill routing. Record implementation authorization separately.
- [ ] Compare baseline, targets and actual outcomes. Explain why to stop or continue. Record significant decisions, trade-offs and reopening triggers. Confirm rollback and data recovery feasibility, mixed-version impact and observable failure signals for high risk.
- [ ] Validate according to project instructions, including tests, types, build, lint and affected integration paths. Record exact commands, results and untested limits. If no change is warranted, publish the evidence and close the ledger without a PR.
- [ ] PR template retained. PR and main-chat update independently explain findings and results. Verify the published content, not just headings. Resolve new structural questions before merge.
- [ ] Record base, reviewed head and tree. Verify checks on that head, required gates, justified skips, outstanding review threads and current base. After green CI, perform an adversarial review using the [review scope](../SKILL.md#review-scope). Seek disconfirming evidence. An implementer's self-review is not independent review; identify who checked which claims. Respect the approved reviewer and model constraints.
- [ ] New changes invalidate prior sign-off. Record the previous and current revisions, base movement, affected paths, regression results, evidence reused with reasons and any trigger for full reassessment. Verify CI and required reviews on the new head. Keep all explicit holds until released.
- [ ] High risk: after green CI and self-review, obtain separate read-only review of the same revision. Record reviewer evidence and main-chat adjudication. No unresolved blockers or missing required review. Run the ledger checker with `--before-merge CODE HEAD` before release; success never overrides an explicit hold or substitutes for live checks.
- [ ] Within authorization only, merge the verified revision without bypassing protections. Confirm actual merge status, resulting revision and tree against reviewed content. Investigate mismatches.
- [ ] Publish final main-chat delivery or precise blockers. Update the same ledger with the actual verification, every carried ID, remaining risks and next action. Do not mark transferred items resolved.
- [ ] Complete any scheduled phase retrospective and record its report. Run `--close CODE` before advancing. If blocked, keep the verified merge fact but do not start the next direction.
