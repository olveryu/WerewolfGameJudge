import { github, ownerLabel } from './stack-review.mjs';

const marker = '<!-- wwgj-full-stack:';

async function mirror(pr, live) {
  const matches = [];
  for (let page = 1; ; page++) {
    const comments = await github(`issues/${pr}/comments?per_page=100&page=${page}`);
    matches.push(
      ...comments.filter(
        (c) => c.user.login === 'github-actions[bot]' && c.body.startsWith(marker),
      ),
    );
    if (comments.length < 100) break;
  }
  if (matches.length > 1) throw new Error(`Ambiguous preview comments on PR #${pr}`);
  const comment = matches[0];
  const body = live
    ? `${marker}${live.name} -->\n全栈试玩（${live.sha}）：${live.site}\n\n独立临时数据库，仅用游客账号。新版发布或移除标签后数据会清空。`
    : `${marker}retired -->\n全栈试玩已关闭。`;
  if (comment && comment.body !== body)
    await github(`issues/comments/${comment.id}`, 'PATCH', { body });
  if (!comment && live) await github(`issues/${pr}/comments`, 'POST', { body });
}

function report(phase, stack) {
  process.stdout.write(`${phase} PR #${stack.pr} sha=${stack.sha} stack=${stack.name}\n`);
}

/** Leave failed candidates registered for the separately authorized cleanup job. */
export async function publish(registry, revision, install, check) {
  const existing = registry.stacks.find((stack) => stack.name === revision.name);
  if (existing) {
    if (existing.state !== 'live' || existing.sha !== revision.sha || existing.pr !== revision.pr)
      throw new Error(`Reconcile conflicting preview ${revision.name} before retrying`);
    report('Already published', existing);
    return existing.site;
  }
  const candidate = await registry.reserve(revision);
  report('Provisioning', candidate);
  const site = await install(candidate);
  if (!site || !(await check())) {
    report('Superseded before activation', candidate);
    return null;
  }
  await registry.activate(candidate, site);
  report('Published', candidate);
  return site;
}

/** Only the registry and live PR state own retention. Comments are a repairable view. */
export async function reconcile(registry, remove, read = github, show = mirror) {
  const failures = [];
  for (const pr of new Set(registry.stacks.map((stack) => stack.pr))) {
    const stacks = registry.stacks.filter((stack) => stack.pr === pr);
    let keep;
    try {
      const pull = await read(`pulls/${pr}`);
      if (await ownerLabel(pr, pull, read)) keep = stacks.find((stack) => stack.state === 'live');
    } catch (error) {
      failures.push(
        new Error(`Cannot confirm PR #${pr}; retained all revisions`, { cause: error }),
      );
      continue;
    }
    try {
      await show(pr, keep);
    } catch (error) {
      failures.push(new Error(`Cannot synchronize PR #${pr} comment`, { cause: error }));
    }
    for (const stack of stacks) {
      if (stack === keep) continue;
      report('Retiring', stack);
      try {
        await registry.retire(stack, remove);
      } catch (error) {
        failures.push(
          new Error(`Failed to retire ${stack.name} at ${stack.sha}`, { cause: error }),
        );
      }
    }
  }
  if (failures.length)
    throw new AggregateError(
      failures,
      'Preview reconciliation incomplete; hourly sweep will retry',
    );
}
