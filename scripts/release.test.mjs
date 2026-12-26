import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';

const announcement = 'packages/web/src/config/announcements.ts';
const target = 'v1.1.0';

function repository(t) {
  const root = mkdtempSync(join(tmpdir(), 'release-test-'));
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, 'work');
  mkdirSync(cwd);
  const env = {
    PATH: `${root}:${process.env.PATH}`,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file',
  };
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const write = (file, text) => {
    const path = join(cwd, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { mode: 0o755 });
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Release Test');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'push.followTags', 'true');
  git('init', '--bare', '-q', '../remote');
  git('remote', 'add', 'origin', '../remote');
  write('package.json', '{"version":"1.0.0"}\n');
  write('CHANGELOG.md', '# Changes\n\n## [1.0.0]\n');
  write('scripts/release.sh', '');
  copyFileSync(new URL('./release.sh', import.meta.url), join(cwd, 'scripts/release.sh'));
  git('add', '.');
  git('commit', '-qm', 'initial');
  git('tag', 'v1.0.0');
  git('push', '-q', 'origin', 'main', 'v1.0.0');
  git('tag', '-a', 'unrelated', '-m', 'not for publication');
  write(
    announcement,
    `export const ANNOUNCEMENTS = { '${target}': { title: 'Update', items: ['change'] } };`,
  );
  git('add', announcement);
  git('commit', '-qm', 'feat: player change');
  const base = git('rev-parse', 'HEAD');
  const run = (gate = 'exit 0', args = ['minor']) => {
    write(
      '../pnpm',
      `#!/bin/sh
set -eu
case "$*" in
  'version minor --no-git-tag-version') mkdir ../bumped; echo '{"version":"1.1.0"}' >package.json ;;
  'exec prettier --write package.json CHANGELOG.md') exit 0 ;;
  'run test:all')
    grep -Fq '1.1.0' package.json
    grep -Fq '## [1.1.0]' CHANGELOG.md
    grep -Fq 'feat: player change' CHANGELOG.md
    touch ../tested
    ${gate} ;;
  *) exit 99 ;;
esac
`,
    );
    return spawnSync('bash', ['scripts/release.sh', ...args], { cwd, env, encoding: 'utf8' });
  };
  return { base, git, run, write, root };
}

// Each case starts real Git processes for both repositories and their hooks.
describe('isolated release', { timeout: 30_000 }, () => {
  test('publishes the tested branch and exact tag only, even with followTags enabled', (t) => {
    const { git, run, root } = repository(t);
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(join(root, 'tested'))).toBe(true);
    const head = git('rev-parse', 'HEAD');
    expect(git('diff', '--name-only', 'HEAD^', 'HEAD')).toBe('CHANGELOG.md\npackage.json');
    expect(git('ls-remote', '--refs', 'origin')).toBe(
      `${head}\trefs/heads/main\n${git('rev-parse', 'v1.0.0')}\trefs/tags/v1.0.0\n${head}\trefs/tags/${target}`,
    );
  });

  test.for(['multiple push URLs', 'different push URL', 'rewritten push URL'])(
    'rejects %s before bump or contacting either receiver',
    (scenario, t) => {
      const { base, git, run, root, write } = repository(t);
      git('init', '--bare', '-q', '../second');
      const refs = git('ls-remote', '--refs', '../remote');
      write('../remote/hooks/pre-receive', '#!/bin/sh\ntouch ../received\n');
      write('../second/hooks/pre-receive', '#!/bin/sh\ntouch ../received\nexit 1\n');
      if (scenario === 'rewritten push URL') {
        git('config', 'url.../second.pushInsteadOf', '../remote');
      } else {
        if (scenario === 'multiple push URLs')
          git('config', '--add', 'remote.origin.pushurl', '../remote');
        git('config', '--add', 'remote.origin.pushurl', '../second');
      }
      const result = run();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('matching origin fetch and push destination');
      expect(existsSync(join(root, 'bumped'))).toBe(false);
      expect(existsSync(join(root, 'received'))).toBe(false);
      expect(git('rev-parse', 'HEAD')).toBe(base);
      expect(git('ls-remote', '--refs', '../remote')).toBe(refs);
      expect(git('ls-remote', '--refs', '../second')).toBe('');
    },
  );

  test('rejects destination drift during tests without printing embedded credentials', (t) => {
    const { git, run } = repository(t);
    const before = git('ls-remote', '--refs', 'origin');
    const result = run(
      'git remote set-url origin https://fixture:private-marker@example.invalid/repo',
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('matching origin fetch and push destination');
    expect(result.stdout + result.stderr).not.toContain('private-marker');
    expect(git('ls-remote', '--refs', '../remote')).toBe(before);
  });

  test.for(['untracked', 'staged', 'local tag', 'remote tag', 'missing copy'])(
    'blocks %s before bump',
    (scenario, t) => {
      const { git, run, write } = repository(t);
      switch (scenario) {
        case 'untracked':
          write('unexpected', 'new');
          break;
        case 'staged':
          write('CHANGELOG.md', 'dirty');
          git('add', 'CHANGELOG.md');
          break;
        case 'local tag':
          git('tag', target, 'HEAD^');
          break;
        case 'remote tag':
          git('push', '-q', 'origin', `HEAD:refs/tags/${target}`);
          break;
        case 'missing copy':
          write(announcement, `export const ANNOUNCEMENTS = {}; // '${target}'`);
          git('commit', '-qam', 'remove copy');
          break;
      }
      const refs = git('ls-remote', '--refs', 'origin');
      expect(run().status).toBe(1);
      expect(git('diff', 'HEAD', '--', 'package.json')).toBe('');
      expect(git('ls-remote', '--refs', 'origin')).toBe(refs);
    },
  );

  test.for([
    'exit 23',
    'touch leaked',
    'echo changed >>CHANGELOG.md',
    'echo changed >>CHANGELOG.md; git add CHANGELOG.md',
  ])('blocks failed or changed candidate: %s', (gate, t) => {
    const { base, git, run } = repository(t);
    expect(run(gate).status).not.toBe(0);
    expect(git('rev-parse', 'HEAD')).toBe(base);
    expect(git('tag', '--list', target)).toBe('');
  });

  test('commit hook modifying the tested tree prevents tagging', (t) => {
    const { run, git, write } = repository(t);
    write(
      '.git/hooks/pre-commit',
      '#!/bin/sh\necho changed >>CHANGELOG.md\ngit add CHANGELOG.md\n',
    );
    expect(run().stderr).toContain('differs from tested candidate');
    expect(git('tag', '--list', target)).toBe('');
  });

  test('does not claim success if the remote refs differ after push', (t) => {
    const { run, write } = repository(t);
    write(
      '../remote/hooks/post-receive',
      '#!/bin/sh\ngit update-ref refs/heads/main refs/tags/v1.0.0\n',
    );
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Remote mismatch');
    expect(result.stdout).not.toContain('Released');
  });

  test.for(['lightweight', 'annotated'])(
    'retries a rejected %s tag using its original object',
    (kind, t) => {
      const { git, run, write, root } = repository(t);
      if (kind === 'annotated') {
        // Exercise a distinct tag object without requiring a signing key in CI.
        write(
          '../git',
          `#!/bin/sh
PATH="\${PATH#*:}"
if [ "$1" = tag ] && [ "$2" = "${target}" ]; then
  exec git tag -a -m original "$2" "$3"
fi
exec git "$@"
`,
        );
      }
      write('../remote/hooks/update', '#!/bin/sh\n[ "$1" != refs/tags/v1.1.0 ]\n');
      const refs = git('ls-remote', '--refs', 'origin');
      const result = run();
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('Do not bump twice');
      const head = git('rev-parse', 'HEAD');
      const tagObject = git('rev-parse', target);
      expect(git('cat-file', '-t', tagObject)).toBe(kind === 'annotated' ? 'tag' : 'commit');
      expect(git('rev-parse', `${tagObject}^{commit}`)).toBe(head);
      const identity = result.stdout.match(/^Release identity: (.+)$/m)[1].split(' ');
      expect(identity.slice(1)).toEqual([
        'refs/heads/main',
        head,
        `refs/tags/${target}`,
        tagObject,
      ]);
      expect(git('ls-remote', '--refs', 'origin')).toBe(refs);
      write('../remote/hooks/update', '#!/bin/sh\nexit 0\n');
      const retry = ['--retry', ...identity];
      git('init', '--bare', '-q', '../second');
      git('remote', 'set-url', 'origin', '../second');
      expect(run('exit 0', retry).stderr).toContain('Retry destination');
      expect(git('ls-remote', '--refs', '../second')).toBe('');
      git('remote', 'set-url', 'origin', '../remote');
      git('update-ref', `refs/tags/${target}`, kind === 'annotated' ? head : 'HEAD^');
      expect(run('exit 0', retry).stderr).toContain('Local tag object changed');
      if (kind === 'lightweight') {
        const wrong = [...retry.slice(0, -1), git('rev-parse', 'HEAD^')];
        expect(run('exit 0', wrong).stderr).toContain('Tag does not point to reviewed commit');
      }
      expect(git('ls-remote', '--refs', 'origin')).toBe(refs);
      git('update-ref', `refs/tags/${target}`, tagObject);
      expect(run('exit 23', retry).status).toBe(23);
      expect(git('ls-remote', '--refs', 'origin')).toBe(refs);
      write(
        '.git/hooks/pre-push',
        `#!/bin/sh
cat >../outgoing
`,
      );
      const recovered = run('exit 0', retry);
      expect(recovered.status, recovered.stderr).toBe(0);
      expect(readFileSync(join(root, 'outgoing'), 'utf8')).toContain(
        `${tagObject} ${tagObject} refs/tags/${target} `,
      );
      expect(git('ls-remote', '--refs', 'origin', 'refs/heads/main')).toBe(
        `${head}\trefs/heads/main`,
      );
      expect(git('ls-remote', '--refs', 'origin', `refs/tags/${target}`)).toBe(
        `${tagObject}\trefs/tags/${target}`,
      );
    },
  );
});
