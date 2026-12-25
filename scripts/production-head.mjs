import { execFileSync } from 'node:child_process';

export function github(endpoint, body) {
  const args = ['api', `repos/${process.env.GITHUB_REPOSITORY}/${endpoint}`];
  if (body) args.push('--input', '-');
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8', input: JSON.stringify(body) }));
}

// Recheck inside the job's concurrency group, next to the remote mutation.
export function stillCurrent(sha, api = github) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error(`Invalid GITHUB_SHA: ${sha}`);
  const head = api('git/ref/heads/main').object.sha;
  if (!/^[a-f0-9]{40}$/.test(head)) throw new Error(`Invalid main head: ${head}`);
  if (head === sha) return true;
  process.stdout.write(`::notice::Skipping superseded ${sha}; main is now ${head}\n`);
  return false;
}
