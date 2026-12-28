import { expect, it } from 'vitest';

import { gitFixture } from './lib/gitFixture.mjs';
import { candidate, checkAnnouncement, publish } from './release.mjs';

const repo = gitFixture(({ git, write }) => {
  write('package.json', '{"version":"1.0.0"}');
  write('CHANGELOG.md', '# Changes\n\n## [1.0.0]\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('tag', 'v1.0.0');
});

it('checks a real isolated release diff independently of the merge title', (t) => {
  const { git, write } = repo(t);
  const base = git('rev-parse', 'HEAD');
  expect(candidate(base, base, git)).toBeNull();
  write('package.json', '{"version":"1.1.0"}');
  write('CHANGELOG.md', '# Changes\n\n## [1.1.0] - 2026-12-26\n\n- Feature\n\n## [1.0.0]\n');
  git('commit', '-qam', 'changed title');
  const sha = git('rev-parse', 'HEAD');
  expect(candidate(base, sha, git)).toMatchObject({ tag: 'v1.1.0', sha, notes: '- Feature' });
  git('tag', 'v1.1.0', base);
  expect(() => candidate(base, sha, git)).toThrow();
  write('extra', 'not reviewed');
  git('add', 'extra');
  git('commit', '-qm', 'extra');
  expect(() => candidate(base, git('rev-parse', 'HEAD'), git)).toThrow(/scope/);
});

it('requires Chinese copy for the candidate', () => {
  const title = 'v1.1.0 更新内容';
  for (const items of [[], [''], ['English']]) {
    expect(() => checkAnnouncement({ title, items }, 'v1.1.0')).toThrow();
  }
  checkAnnouncement({ title, items: ['新玩法'] }, 'v1.1.0');
});

const sha = 'a'.repeat(40);
const release = { sha, tag: 'v1.1.0', notes: '- Feature' };
function host() {
  const state = { writes: [], interrupt: false };
  const api = (path, body) => {
    if (body) state.writes.push(path);
    switch (path) {
      case 'git/matching-refs/tags/v1.1.0':
        return state.tag ? [state.tag] : [];
      case 'git/refs':
        state.tag = { ref: body.ref, object: { type: 'commit', sha: body.sha } };
        return state.tag;
      case 'git/ref/tags/v1.1.0':
        return state.tag;
      case 'releases/tags/v1.1.0':
        return state.release;
      case 'releases':
        if (state.interrupt) throw new Error('interrupted');
        state.release = body;
        return body;
      default:
        throw new Error(path);
    }
  };
  return { state, api };
}

it('recovers after tag creation without recreating either object or changing SHA', async () => {
  const { state, api } = host();
  state.interrupt = true;
  await expect(publish(release, api)).rejects.toThrow('interrupted');
  state.interrupt = false;
  await publish(release, api);
  await publish(release, api);
  expect(state.writes).toEqual(['git/refs', 'releases', 'releases']);
  expect(state.release.target_commitish).toBe(sha);
  state.tag.object.sha = 'b'.repeat(40);
  await expect(publish(release, api)).rejects.toThrow(/remote tag/);
  expect(state.writes).toHaveLength(3);
});

it('publishes without PR metadata and refuses to repair conflicting release data', async () => {
  const { state, api } = host();
  await publish(release, api);
  expect(state.writes).toEqual(['git/refs', 'releases']);
  state.release.body = 'other notes';
  await expect(publish(release, api)).rejects.toThrow(/Conflicting GitHub Release/);
  state.tag = undefined;
  await expect(publish(release, api)).rejects.toThrow(/without its tag/);
  expect(state.writes).toHaveLength(2);
});
