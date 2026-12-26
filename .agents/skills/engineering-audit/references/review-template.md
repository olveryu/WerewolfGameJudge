# Main-chat engineering assessment

Use the user's language. Keep the report readable without opening the PR. Distinguish initial judgment, revised judgment and final delivery.

## Direction, baseline and verdict

State the scope, exact revision, incoming IDs, non-goals, overall rating, strongest decision and highest-priority improvement. Explain the actual call path and ownership boundaries.

| ID      | Risk and reason             | Baseline                          | Target / invariant             | Test and control                  | Stop condition                  | Actual result |
| ------- | --------------------------- | --------------------------------- | ------------------------------ | --------------------------------- | ------------------------------- | ------------- |
| Example | High: concurrent settlement | Stale timer decides a later phase | Only the current timer decides | Delay old task; rename as control | Both pass without a global lock | Pending       |

| Module                       | Rating    | Evidence and strengths                   | Weakness or trade-off     | Decision and rationale                                           |
| ---------------------------- | --------- | ---------------------------------------- | ------------------------- | ---------------------------------------------------------------- |
| Example: command persistence | Excellent | Atomic state and receipt survive retries | External work is separate | Retain transaction; test failure between commit and notification |

Use **优秀 / 很好 / 良好 / 合格 / 需局部重构 / 建议重写** or equivalents. Excellent means a proven design worth reusing; adequate means functional with material costs. Mark insufficient evidence as unassessed. Rate design independently of incident severity and test counts.

## Findings and alternatives

For each ID include:

- Priority, evidence level (observation, hypothesis, reproduction, measurement), source location, affected behavior, cause and impact. Do not infer production frequency from injected failures.
- Current strengths, known trade-offs, alternative from a clean slate, cost of transition, and why retain, optimize, refactor or rewrite. Consider a mature library where relevant, not novelty alone.
- Acceptance criteria, counterexample, positive control, preservation requirements, and what would reverse the recommendation. Identify missing evidence and the next responsible direction.

Assess performance, operating costs, coupling, extension points, complexity, error handling, diagnostics, recovery, test realism and quality gates. Give the implementation order and explain what should not change.

For high risk, state what can be rolled back in code, what persists after rollback, mixed-version effects, detection signals, rollback triggers, and the safe recovery path for irreversible effects. Do not perform deployment or rollback without authorization.

## Update at PR and delivery

After a proposal changes, trace each ID from entry point through callers, permissions, recovery, tests, fixtures, skills and documentation to the actual executor. List what stays, migrates or retires and why. Approval of a proposal alone never authorizes implementation.

Repeat the assessment with actual implementation evidence. For each ID compare proposal versus result, changed rating and reason, tests and limitations. State what remains merely adequate even if all tests pass. Include focused validation results, CI, review status, unresolved decisions and deferred IDs. Do not describe a pending check as passed.

Report self-review and independent review separately, with revisions and dispositions. Link applicable decisions. At a phase boundary add a cross-direction assessment: baseline versus combined result, regressions, contradictions, net maintenance cost, open IDs and next action.
