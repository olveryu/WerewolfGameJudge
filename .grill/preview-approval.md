# Grill: Full-stack preview approval

Date: 2026-12-22

## Intent

Approve a trusted friend's full-stack preview once per PR while its label remains active.

## Key decisions

- Allow only the fork author on the trusted list and the upstream owner to advance the approved revision by fast-forward. Ordinary merges qualify.
- Reapprove after another pusher, a history rewrite, missing evidence, removal of the label or closure. A later trusted push cannot revive a revoked grant.
- Cancel obsolete waiting requests. Treat an outdated revision as superseded, not a failed installation. Never deploy the superseded code.

## Constraints

Keep CI, artifact checks, isolated resources and independent Pages permissions. Do not extend trust to other PRs.
