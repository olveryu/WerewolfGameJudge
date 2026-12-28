import { posix } from 'node:path';

const statuses = new Set(['Proposed', 'Accepted', 'Rejected', 'Superseded', 'Deprecated']);
const index = 'docs/README.md';
const template = 'docs/adr/template.md';
const directory = /^docs\/(?:adr|primitives)\//;

function fields(text, names, fail) {
  const values = {};
  const lines = text.split('\n');
  for (const name of names) {
    const prefix = `- ${name}：`;
    const rows = lines.filter((line) => line.startsWith(prefix));
    const value = rows[0]?.slice(prefix.length).trim();
    if (rows.length !== 1 || !value) fail(`Expected one nonempty ${name}`);
    values[name] = value ?? '';
  }
  return values;
}

function links(text) {
  return Array.from(text.matchAll(/\[([^\]\n]*)\]\(([^)\n]+)\)/g), ([, label, target]) => ({
    label,
    path: target.split('#')[0],
  }));
}

function checkChains(records, fail) {
  for (const [id, record] of records) {
    const seen = new Set([id]);
    let next = record.next;
    while (next) {
      if (seen.has(next)) {
        fail(record.file, `Replacement cycle at ${next}`);
        break;
      }
      seen.add(next);
      const target = records.get(next);
      if (!target || !['Accepted', 'Superseded', 'Deprecated'].includes(target.status)) {
        fail(record.file, `Invalid successor ${next}`);
        break;
      }
      next = target.next;
    }
  }
}

/** Validate the small, single-line Markdown record format, not the merits of a decision. */
export function checkKnowledge(files, read, failures) {
  const known = new Set(files);
  const documents = files.filter((file) => directory.test(file) && file.endsWith('.md'));
  const contents = known.has(index) ? read(index) : '';
  const registrations = links(contents).filter(({ path }) => directory.test(`docs/${path}`));
  if (!documents.length && !registrations.length) return;
  const fail = (file, message) => failures.push({ check: 'knowledge', file, message });
  const records = new Map();
  if (!known.has(template)) fail(index, 'Missing ADR template');
  for (const { path, label } of registrations) {
    if (!known.has(`docs/${path}`)) fail(index, `Missing registration target ${path}`);
    if (`docs/${path}` !== template && posix.basename(path) !== `${label}.md`)
      fail(index, `Bad index ID ${label}`);
    const section = path.startsWith('adr/') ? 'ADR' : 'Primitives';
    const body = contents.split(`## ${section}\n`)[1]?.split('\n## ')[0];
    if (!body?.includes(`[${label}](${path})`)) fail(index, `Expected ${label} in ${section}`);
  }
  for (const file of documents) {
    const error = (message) => fail(file, message);
    const text = read(file);
    const registered = registrations.filter(({ path }) => `docs/${path}` === file);
    if (registered.length !== 1) error('Expected exactly one index registration');
    if (file === template) continue;
    const adr = file.startsWith('docs/adr/');
    const id = text.match(/^# (\S+) .+/)?.[1];
    if (text.match(/^# /gm)?.length !== 1) error('Expected exactly one record title');
    if (!id || !(adr ? /^ADR-\d{3}$/ : /^P-[A-Z]+(?:-[A-Z]+)*$/).test(id)) {
      error('Invalid record ID');
      continue;
    }
    if (records.has(id)) error(`Duplicate ID ${id}`);
    if (file !== `docs/${adr ? 'adr' : 'primitives'}/${id}.md`) error(`Filename mismatch ${id}`);
    const record = { file };
    records.set(id, record);
    const required = adr ? ['证据'] : ['实现', '范例', '验证', '决策'];
    const labels = adr
      ? ['状态', '替代为', '背景', '方案', '决策', '取舍', '不变量', '重评']
      : ['适用', '不适用', '约束'];
    const data = fields(text, [...labels, ...required], error);
    const resolve = (path) => posix.join(posix.dirname(file), path);
    for (const { path, label } of links(text)) {
      if (/^https?:/.test(path)) continue;
      const target = resolve(path);
      if (!path || posix.isAbsolute(path) || !known.has(target)) error(`Bad reference ${path}`);
      if (
        directory.test(target) &&
        target !== template &&
        /^(ADR-|P-)/.test(label) &&
        posix.basename(target) !== `${label}.md`
      )
        error(`Bad ID reference ${label}`);
    }
    for (const name of required) {
      const evidence = links(data[name]);
      if (
        !evidence.length ||
        evidence.some(({ path }) => {
          const target = resolve(path);
          if (!known.has(target) || target === file) return true;
          return name === '决策'
            ? !/^docs\/adr\/ADR-\d{3}\.md$/.test(target)
            : directory.test(target) || target === index;
        })
      )
        error(`Invalid local evidence for ${name}`);
    }
    if (!adr) continue;
    record.status = data.状态;
    if (!statuses.has(record.status)) error('Invalid status');
    if (record.status === 'Superseded') {
      record.next = data.替代为.match(/^\[(ADR-\d{3})\]\(\1\.md\)$/)?.[1];
      if (!record.next) error('Missing successor');
    } else if (data.替代为 !== '无') error('Unexpected successor');
  }
  checkChains(records, fail);
}
