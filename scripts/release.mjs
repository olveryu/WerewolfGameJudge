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
  assert.match(base, /^[a-f0-9]{40}$/);
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(read('rev-parse', 'HEAD'), sha);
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
  return { tag, sha, notes, tree: read('rev-parse', `${sha}^{tree}`) };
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

/** Refuse direct pushes, stale PR results and any attempt to move an existing release. */
export async function publish({ tag, sha, notes, tree }, api = request) {
  const pulls = await api(`commits/${sha}/pulls`);
  const matches = pulls.filter(
    (pr) =>
      pr.merged_at &&
      pr.merge_commit_sha === sha &&
      pr.base.repo.full_name === repository &&
      pr.base.ref === 'main' &&
      pr.head.repo?.full_name === repository &&
      pr.head.ref === `release/${tag}`,
  );
  assert.equal(matches.length, 1, 'Expected one merged release PR');
  const [pr] = matches;
  const head = pr.head.sha;
  assert.match(head, /^[a-f0-9]{40}$/);
  assert.equal((await api(`git/commits/${head}`)).tree.sha, tree, 'PR tree differs from merge');
  const runs = await api(`actions/workflows/ci-pr.yml/runs?event=pull_request&head_sha=${head}`);
  const run = runs.workflow_runs.find(
    (item) =>
      item.head_sha === head && item.pull_requests.some((pull) => pull.number === pr.number),
  );
  assert(run?.status === 'completed' && run.conclusion === 'success', 'Missing successful PR CI');
  const { jobs } = await api(`actions/runs/${run.id}/jobs?per_page=100`);
  assert(
    jobs.some((job) => job.name === 'ci-gate' && job.conclusion === 'success'),
    'Missing PR gate',
  );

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
  const release = candidate(BASE_SHA, GITHUB_SHA);
  if (process.argv[2] === 'check') {
    if (release) {
      if (GITHUB_EVENT_NAME === 'pull_request')
        assert.equal(process.env.GITHUB_HEAD_REF, `release/${release.tag}`);
      const { ANNOUNCEMENTS } = await import('../packages/web/src/config/announcements.ts');
      checkAnnouncement(ANNOUNCEMENTS[release.tag], release.tag);
      appendFileSync(process.env.GITHUB_OUTPUT, `tag=${release.tag}\n`);
    }
  } else {
    assert.equal(process.argv[2], 'publish');
    assert.equal(GITHUB_REPOSITORY, repository);
    assert.equal(GITHUB_EVENT_NAME, 'push');
    assert.equal(GITHUB_REF, 'refs/heads/main');
    assert(
      release && release.tag === RELEASE_TAG && process.env.GH_TOKEN,
      'Missing release identity',
    );
    await publish(release);
  }
}
