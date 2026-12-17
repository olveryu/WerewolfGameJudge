# Delivery checks

These are procedural checks, not repository enforcement. Stop on missing evidence. A hold overrides previously granted merge permission.

- [ ] Verified baseline, actual implementation and every incoming ledger ID. Main-chat initial response includes engineering judgments, alternatives and acceptance criteria before implementation.
- [ ] Findings have explicit dispositions. Reproduce before claiming a defect. Include a counterexample and a positive control when meaningful. A change to a gate preserves or improves its original protection.
- [ ] Compare baseline, targets and actual outcomes. Explain why to stop or continue. Record significant decisions, trade-offs and reopening triggers. Confirm rollback and data recovery feasibility, mixed-version impact and observable failure signals for high risk.
- [ ] Validate according to project instructions, including tests, types, build, lint and affected integration paths. Record exact commands, results and untested limits. If no change is warranted, publish the evidence, record a `no-change` delivery and close the ledger without a PR.
- [ ] PR template retained. PR and main-chat update independently explain findings and results. Verify the published content, not just headings. Resolve new structural questions before merge.
- [ ] Record base, reviewed head and tree. Verify checks on that head, required gates, justified skips, outstanding review threads and current base. After green CI the implementer self-reviews every changed file and affected interactions, seeking disconfirming evidence. Self-review is not independent review; identify who checked which claims. Respect the approved reviewer and model constraints.
- [ ] New changes invalidate prior sign-off. Revalidate, recheck CI and repeat review on the new revision. Reassess a moved base before merge. Keep all explicit holds until released.
- [ ] After green CI and self-review, obtain read-only review of the same revision through `independent-review`. Record reviewer evidence and main-chat adjudication. No unresolved blockers or missing required review. Run the ledger checker with `--before-merge HEAD` before release; success never overrides an explicit hold or substitutes for live checks.
- [ ] Within authorization only, merge the verified revision without bypassing protections. Confirm actual merge status, resulting revision and tree against reviewed content. Investigate mismatches.
- [ ] Publish final main-chat delivery or precise blockers. Update the same ledger with the actual verification, every carried ID, remaining risks and next action. Do not mark transferred items resolved.
- [ ] Run `--close` after recording delivery. If blocked, keep the verified merge fact and resolve the missing evidence.
