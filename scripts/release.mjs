import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const repository = 'olveryu/WerewolfGameJudge';
const announcement = 'packages/web/src/config/announcements.ts';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();

function parts(version) {
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  const numbers = version.split('.').map(Number);
  assert(numbers.every(Number.isSafeInteger), 'Invalid version');
  return numbers;
}

/** Validate the exact diff from the event base, including squash and merge commits. */
export function candidate(base, sha, read = git) {
  assert.equal(read('rev-parse', 'HEAD'), sha);
  return releaseAt(base, sha, read);
}

function releaseAt(base, sha, read) {
  assert.match(base, /^[a-f0-9]{40}$/);
  assert.match(sha, /^[a-f0-9]{40}$/);
  const manifest = (commit) => JSON.parse(read('show', `${commit}:package.json`));
  const before = manifest(base);
  const after = manifest(sha);
  if (before.version === after.version) return null;
  assert.equal(read('rev-parse', '--is-shallow-repository'), 'false');
  assert.equal(read('merge-base', base, sha), base);
  const previous = `v${before.version}`;
  assert.equal(read('describe', '--tags', '--match', 'v[0-9]*', '--abbrev=0', base), previous);
  const old = parts(before.version);
  const next = parts(after.version);
  const index = next.findIndex((value, i) => value !== old[i]);
  assert(
    next[index] === old[index] + 1 && next.slice(index + 1).every((value) => value === 0),
    'Expected one release bump',
  );
  assert.deepEqual(after, { ...before, version: after.version }, 'Unexpected manifest changes');
  const files = read('diff', '--name-only', '--no-renames', base, sha).split('\n');
  assert.deepEqual(
    files.filter((file) => file !== announcement),
    ['CHANGELOG.md', 'package.json'],
    'Unexpected release scope',
  );
  const tag = `v${after.version}`;
  const prior = read('show', `${base}:CHANGELOG.md`);
  const current = read('show', `${sha}:CHANGELOG.md`);
  const start = prior.search(/^## /m);
  assert(start >= 0 && !prior.includes(`## [${after.version}]`), 'Invalid previous changelog');
  assert(
    current.startsWith(prior.slice(0, start)) && current.endsWith(prior.slice(start)),
    'Changed changelog history',
  );
  const section = current.slice(start, current.length - prior.length + start).trim();
  const [heading, ...lines] = section.split('\n');
  assert.equal(heading.slice(0, -10), `## [${after.version}] - `);
  assert.match(heading.slice(-10), /^\d{4}-\d\d-\d\d$/);
  const notes = lines.join('\n').trim();
  assert(/^- \S/m.test(notes) && !/^## /m.test(notes), 'Missing or ambiguous release notes');
  const localTag = read('tag', '--list', tag);
  if (localTag) assert.equal(read('rev-parse', `refs/tags/${tag}`), sha, 'Conflicting local tag');
  return { tag, sha, notes };
}

/** Run only in the read-only quality job; publication never executes announcement code. */
export function checkAnnouncement(entry, tag) {
  assert(
    entry?.title?.includes(tag) &&
      /\p{Script=Han}/u.test(entry.title) &&
      Array.isArray(entry.items) &&
      entry.items.length &&
      entry.items.every((item) => typeof item === 'string' && /\p{Script=Han}/u.test(item)),
    `Missing Chinese announcement for ${tag}`,
  );
}

async function request(path, body) {
  const response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (response.status === 404 && !body && path.startsWith('releases/tags/')) return null;
  if (!response.ok) throw new Error(`GitHub ${path}: HTTP ${response.status}`);
  return response.json();
}

/** Read historical data only. The original release job proves the push was a validated candidate. */
export async function recoveryCandidate(sha, api = request, read = git) {
  assert.match(sha, /^[a-f0-9]{40}$/, 'Expected the full original main push SHA');
  assert.equal(read('merge-base', sha, 'HEAD'), sha, 'Release commit is not on main');
  const runs = await api(`actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=${sha}`);
  assert.equal(runs.total_count, 1, `Expected one CI · Main push for ${sha}`);
  const [run] = runs.workflow_runs;
  assert(
    run?.event === 'push' &&
      run.path === '.github/workflows/ci.yml' &&
      run.head_repository?.full_name === repository &&
      run.head_branch === 'main' &&
      run.head_sha === sha &&
      run.status === 'completed',
    `Missing completed CI · Main push for ${sha}`,
  );
  // A failed publication makes the whole run red. Check the gate in that exact attempt instead.
  const { jobs } = await api(
    `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
  );
  const requireJob = (name, conclusions) => {
    const matches = jobs.filter((job) => job.name === name);
    const [job] = matches;
    assert(
      matches.length === 1 &&
        job.run_id === run.id &&
        job.run_attempt === run.run_attempt &&
        job.head_sha === sha &&
        conclusions.includes(job.conclusion),
      `Invalid ${name} evidence for run ${run.id}, attempt ${run.run_attempt}`,
    );
  };
  requireJob('ci-gate', ['success']);
  requireJob('github-release', ['success', 'failure']);
  const release = releaseAt(read('rev-parse', `${sha}^1`), sha, read);
  assert(release, 'No version bump at the requested commit');
  return release;
}

/** Publish the gated main push, resuming partial publication without replacing existing objects. */
export async function publish({ tag, sha, notes }, api = request) {
  const ref = `refs/tags/${tag}`;
  const refs = await api(`git/matching-refs/tags/${tag}`);
  const existing = refs.find((item) => item.ref === ref);
  const release = await api(`releases/tags/${tag}`);
  const body = `> Source release only. Check CI · Main for deployment status. WeChat publication is manual.\n\n${notes}`;
  if (!existing) {
    assert(!release, 'Release exists without its tag');
    await api('git/refs', { ref, sha });
  }
  const verifyTag = async () => {
    const result = await api(`git/ref/tags/${tag}`);
    assert(
      result.ref === ref && result.object.type === 'commit' && result.object.sha === sha,
      'Conflicting remote tag',
    );
  };
  await verifyTag();
  if (!release) {
    await api('releases', {
      tag_name: tag,
      target_commitish: sha,
      name: tag,
      body,
      make_latest: 'legacy',
    });
  }
  const published = await api(`releases/tags/${tag}`);
  assert(
    published?.tag_name === tag &&
      !published.draft &&
      !published.prerelease &&
      published.body?.replaceAll('\r\n', '\n') === body,
    'Conflicting GitHub Release',
  );
  await verifyTag();
}

if (import.meta.main) {
  const { BASE_SHA, GITHUB_SHA, GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_REPOSITORY, RELEASE_TAG } =
    process.env;
  const command = process.argv[2];
  if (command === 'check') {
    const release = candidate(BASE_SHA, GITHUB_SHA);
    if (release) {
      const { ANNOUNCEMENTS } = await import('../packages/web/src/config/announcements.ts');
      checkAnnouncement(ANNOUNCEMENTS[release.tag], release.tag);
      appendFileSync(process.env.GITHUB_OUTPUT, `tag=${release.tag}\n`);
    }
  } else {
    assert.equal(GITHUB_REPOSITORY, repository);
    assert.equal(GITHUB_REF, 'refs/heads/main');
    assert(process.env.GH_TOKEN, 'Missing GitHub token');
    if (command === 'recover') {
      assert.equal(GITHUB_EVENT_NAME, 'workflow_dispatch');
      assert.equal(git('rev-parse', 'HEAD'), GITHUB_SHA);
      const release = await recoveryCandidate(process.env.RECOVERY_SHA);
      await publish(release);
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `Verified ${release.tag} at ${release.sha}\n`,
      );
    } else {
      assert.equal(command, 'publish');
      assert.equal(GITHUB_EVENT_NAME, 'push');
      const release = candidate(BASE_SHA, GITHUB_SHA);
      assert(release && release.tag === RELEASE_TAG, 'Missing release identity');
      await publish(release);
    }
  }
}
