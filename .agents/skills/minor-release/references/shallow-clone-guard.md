# Verify release history

Check `git rev-parse --is-shallow-repository` before summarizing and again before publication. If shallow, fetch full history with `git fetch --unshallow origin` and recheck. Fetch missing release tags and compare the previous tag with origin. Never use a placeholder changelog.

Run `git describe --tags --match 'v[0-9]*' --abbrev=0 HEAD`. Require the tag matching the current root version on the approved history. Stop on missing or conflicting evidence. Repeat after changing checkout or history.
