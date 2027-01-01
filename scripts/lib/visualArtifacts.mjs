import assert from 'node:assert/strict';

/** Select one live GitHub artifact from this run and attempt. */
export function artifactFor(artifacts, name, run) {
  const matches = artifacts.filter((item) => item.name === name);
  assert.equal(matches.length, 1, `Missing or duplicate artifact ${name}`);
  const [item] = matches;
  assert.equal(item.workflow_run.id, run.id);
  assert.equal(item.workflow_run.head_sha, run.head_sha);
  assert.equal(item.expired, false);
  assert(
    Date.parse(item.expires_at) > Date.now() &&
      Date.parse(item.created_at) >= Date.parse(run.run_started_at),
  );
  assert.match(item.digest, /^sha256:[a-f0-9]{64}$/);
  assert(Number.isSafeInteger(item.id) && item.id > 0);
  return item;
}
