import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { z } from 'zod';

import { readEvidencePair } from './visual-evidence.mjs';

const evidence = z.strictObject({
  image: z.string().regex(/^[a-zA-Z0-9_-]+\.png$/),
  text: z.string().optional(),
  buttons: z
    .array(z.strictObject({ name: z.string(), disabled: z.boolean() }))
    .min(1)
    .optional(),
});
const entry = z.strictObject({
  pair: z.unknown().transform(readEvidencePair),
  title: z.string().trim().min(1),
  note: z.string().trim().min(1).optional(),
  crop: z.tuple([z.int().nonnegative(), z.int().positive()]).optional(),
  left: evidence,
  right: evidence,
});

const purposes = {
  proposal: '设计提案',
  archive: '历史记录',
  regression: '回归对照',
  revision: '版本对照',
  progression: '步骤对照',
};
const sources = {
  historical: '历史原件 · 版本未知',
  mock: '静态模拟 · 非实现',
  offline: '离线采集',
  live: '在线采集',
  baseline: '回归基线',
  candidate: '回归候选',
  diff: '像素差异',
};

function escapeText(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function readImage(root, name, state) {
  const file = join(root, name);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size < 24 || stat.size > 80 * 1024 * 1024)
    throw new Error(`Expected a regular PNG file up to 80 MiB: ${name}`);
  const bytes = readFileSync(file);
  const { width, height } = state;
  if (
    bytes.readUInt32BE(16) !== width ||
    bytes.readUInt32BE(20) !== height ||
    width * height > 16_777_216
  )
    throw new Error(`Unexpected image dimensions: ${name}`);
  const image = PNG.sync.read(bytes);
  if (image.width !== width || image.height !== height) throw new Error(`Invalid PNG: ${name}`);
  return { pixels: image.data, url: `data:image/png;base64,${bytes.toString('base64')}` };
}

function compareRows(left, right, { width, height }, crop) {
  if (crop && (crop[0] >= crop[1] || crop[1] > height)) throw new Error('Invalid summary crop');
  let first = height;
  let last = -1;
  const stride = width * 4;
  for (let y = 0; y < height; y++) {
    const offset = y * stride;
    if (!left.subarray(offset, offset + stride).equals(right.subarray(offset, offset + stride))) {
      first = Math.min(first, y);
      last = y;
    }
  }
  return {
    pixels: last === -1 ? '相同' : '变化',
    range: last === -1 ? '' : ` · y=${first}–${last}`,
    outside: crop && last !== -1 && (first < crop[0] || last >= crop[1]),
  };
}

function difference(left, right) {
  if (left === undefined || right === undefined) return '未知';
  return isDeepStrictEqual(left, right) ? '相同' : '变化';
}

function figure(label, image, source) {
  return `<figure>
    <figcaption>${label} · ${sources[source.kind]}</figcaption>
    <div class="pane" tabindex="0" role="region" aria-label="${label}全图">
      <img loading="lazy" alt="${label} · ${sources[source.kind]}" src="${image.url}">
    </div>
  </figure>`;
}

function details(label, content, source) {
  const reference =
    'revision' in source
      ? `${source.revision} · 输入 ${source.inputDigest} · 环境 ${source.environmentDigest}`
      : source.reference;
  const buttons = content.buttons
    ?.map(({ name, disabled }) => `${escapeText(name)}${disabled ? '（禁用）' : ''}`)
    .join('\n');
  return `<div><strong>${label} · ${sources[source.kind]}</strong>
    <p>文字：${content.text === undefined ? '未知' : escapeText(content.text)}</p>
    <p>限定按钮：${buttons ?? '未知'}</p><small>${reference}</small></div>`;
}

function renderEntry(root, item, keys) {
  const { pair, title, note, crop, left, right } = item;
  const { state } = pair.left;
  const key = JSON.stringify([pair.purpose, state, pair.right.state]);
  if (keys.has(key)) throw new Error(`Duplicate evidence key: ${key}`);
  keys.add(key);
  const id = `case-${createHash('sha256').update(key).digest('hex').slice(0, 20)}`;
  const a = readImage(root, left.image, state);
  const b = readImage(root, right.image, pair.right.state);
  const { pixels, range, outside } = compareRows(a.pixels, b.pixels, state, crop);
  const text = difference(left.text, right.text);
  const semantics = difference(left.buttons, right.buttons);
  const unassessed = outside === undefined;
  const tags = [
    `文字${text}`,
    `像素${pixels}`,
    `限定语义${semantics}`,
    ...(outside ? ['裁外变化'] : []),
    ...(unassessed ? ['裁外未评估'] : []),
  ];
  const name = escapeText(title);
  const warning = outside
    ? `<p class="notice">变化超出摘要 y=[${crop[0]}, ${crop[1]})，请核对两侧全图。</p>`
    : '';
  return {
    tags,
    link: `<a href="#${id}">${name}${outside ? ' · 裁外' : ''}</a>`,
    article: `<article id="${id}" tabindex="-1" style="--double-width:${state.width * 2}px" data-group="${state.group}" data-actor="${state.actor}"
      data-purpose="${purposes[pair.purpose]}" data-tags="${tags.join(' ')}">
      <small>${purposes[pair.purpose]} · ${state.width} × ${state.height} · 字号 ${state.textPercent}% · ${state.project}</small>
      <h2>${name}</h2>
      ${note ? `<p class="notice">${escapeText(note)}</p>` : ''}${warning}
      <p class="signals">文字${text} / 像素${pixels}${range} / 限定语义${semantics}${unassessed ? ' / 裁外未评估' : ''}</p>
      <div class="pair">${figure('左', a, pair.left.source)}${figure('右', b, pair.right.source)}</div>
      <details open><summary>文字、限定按钮名称及禁用状态</summary>
        <div class="pair">${details('左', left, pair.left.source)}${details('右', right, pair.right.source)}</div>
      </details>
      <details><summary>业务键与检查点</summary><code>${escapeText(key)}</code></details>
      <a href="#top">返回筛选</a>
    </article>`,
  };
}

/** Build a self-contained review without running or linking any input document. */
export function renderReview(manifest) {
  const items = z
    .array(entry)
    .min(1)
    .parse(JSON.parse(readFileSync(manifest, 'utf8')));
  const keys = new Set();
  const rows = items.map((item) => renderEntry(dirname(manifest), item, keys));
  return reviewDocument(rows);
}

function reviewDocument(rows, ciSummary, origin = ciSummary ? 'CI 证据' : '本地证据') {
  const template = readFileSync(new URL('./lib/visual-review.html', import.meta.url), 'utf8');
  const script = readFileSync(
    new URL('./lib/visual-review.js', import.meta.url),
    'utf8',
  ).replaceAll('\r\n', '\n');
  const hash = createHash('sha256').update(script).digest('base64');
  const count = (tag) => rows.filter((row) => row.tags.includes(tag)).length;
  const unassessed = count('裁外未评估');
  const assessed = rows.length - unassessed;
  const cropSummary =
    assessed === 0
      ? `裁外变化：未评估（${unassessed} 对未指定裁区）`
      : `裁外变化 ${count('裁外变化')} / 已评估 ${assessed} 对 · 未评估 ${unassessed} 对`;
  const slots = {
    origin,
    groupLabel: ciSummary ? '游戏' : '游戏',
    purposeLabel: ciSummary ? '页面 / 组' : '用途',
    actorLabel: ciSummary ? '项目 / 设备' : '视角',
    note: ciSummary
      ? '仅供审查，不代表批准。未知归属不推断为业务覆盖。'
      : '全图逐行比较，不是 CI 像素门禁。限定语义只比较所列按钮；未知不等于相同。未验证交互、构建来源或审批。',
    scriptTag: `<script>${script}</script>`,
    hash,
    count: rows.length,
    summary:
      ciSummary ??
      [
        cropSummary,
        ...['文字变化', '文字相同', '文字未知', '像素变化', '限定语义变化', '限定语义未知'].map(
          (tag) => `${tag} ${count(tag)}`,
        ),
      ].join('　'),
    links: rows.map((row) => row.link).join(''),
    articles: rows.map((row) => row.article).join(''),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, slot) => slots[slot]);
}

/** Use the same offline navigation, CSP, zoom and synchronized panes for CI evidence. */
export function renderCIReview(index, load) {
  const { coverage, counts } = index;
  if (index.comparison !== 'complete' || index.missing.length)
    throw new Error('Cannot review incomplete comparison');
  const summary = `${coverage.scope} · 匹配 ${counts.match} · 差异 ${counts.difference} · 新增 ${counts.new} · 缺片 ${index.missing.length} · 未选 ${coverage.excluded.length} · 缺归属 ${Object.values(coverage.images).filter((t) => !t.owner).length}`;
  const changes = index.rows.filter(({ outcome }) => outcome === 'difference' || outcome === 'new');
  if (!changes.length)
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'">
<title>CI 视觉审查 · 无差异</title></head><body><main>
<h1>本次比较范围内无差异</h1><p>${escapeText(summary)}</p>
<p>未选项不计入匹配。完整结果见 summary.md 和 visual-index.json。</p>
</main></body></html>`;
  const rows = changes.map(({ name, outcome, state }, i) => {
    const { owner, project, file, region } = coverage.images[name];
    const checkpoint = state
      ? `${state.group} / ${state.scene} / ${state.actor} · ${state.width}×${state.height}`
      : '未映射视角，按原图核对';
    const page = file.split('/').at(-1).split('.')[0];
    const group = owner ?? '未归属';
    for (const token of [page, group, project, outcome])
      if (!/^[\w-]+$|^未归属$/.test(token)) throw new Error('Invalid filter');
    const image = (kind) => ({
      url: `data:image/png;base64,${load(name, kind).toString('base64')}`,
    });
    const before =
      outcome === 'new'
        ? '<p>新增，无原图</p>'
        : figure('原图', image('baseline'), { kind: 'baseline' });
    const diff =
      outcome === 'difference'
        ? `<details><summary>查看差异图</summary>${figure('差异', image('diff'), { kind: 'diff' })}</details>`
        : '';
    return {
      tags: [outcome],
      link: `<a href="#ci-${i}">${escapeText(name)}</a>`,
      article: `<article id="ci-${i}" tabindex="-1" data-purpose="${page}" data-group="${group}" data-actor="${project}" data-tags="${outcome}">
 <h2>${escapeText(name)}</h2><p>${group} · ${page} · ${project} · ${escapeText(region ?? outcome)}</p>
 <p>${escapeText(checkpoint)}</p>
 <div class="pair">${before}${figure('候选', image('candidate'), { kind: 'candidate' })}</div>${diff}</article>`,
    };
  });
  return reviewDocument(rows, escapeText(summary), index.source.tree ? '本地正式候选' : 'CI 证据');
}

if (import.meta.main) {
  const [manifest, output, ...extra] = process.argv.slice(2);
  if (!manifest || !output?.endsWith('.html') || extra.length)
    throw new Error('Usage: node scripts/visual-review.mjs MANIFEST.json NEW.html');
  writeFileSync(output, renderReview(manifest), { flag: 'wx' });
}
