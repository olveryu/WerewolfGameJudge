#!/usr/bin/env node
/**
 * validate-agent-files.mjs — VALIDATE-ONLY checker for the generic
 * agent-file set. It never generates files and never edits anything.
 *
 * It checks, by walking the filesystem (node:fs only; no shell-out, no
 * network, no git):
 *   (a) root AGENTS.md budgets from agent-budget.mjs;
 *       each nested AGENTS.md <= 100 lines; each SKILL.md <= 500 lines
 *       and body < 5000 tokens (see estimateTokens); description
 *       <= 1024 characters;
 *   (b) skill frontmatter: YAML at byte 0, only the six allowed keys,
 *       name == folder name, name charset/length, description non-empty;
 *       nested files are plain markdown — frontmatter is NOT required
 *       on AGENTS.md files;
 *   (c) forbidden tool-specific files/directories are absent;
 *   (d) explicit project file and script references in maintained
 *       instructions must resolve. Report ambiguous Markdown mentions
 *       separately from archive and vendor findings (docs/agent-config.md).
 *   (e) duplicate-heading report: identical top-level headings across
 *       files are reported, never failed;
 *   (f) provenance phrasing: every AGENTS.md, every local skill
 *       markdown file (vendored skills excluded), and the files in
 *       PROSE_CHECKED_FILES must state rules directly; a phrasing in
 *       PROVENANCE_PATTERNS outside code fails with file:line.
 *
 * Exit code is 0 only when (a), (b), (c), (d) and (f) pass. Warnings and
 * the duplicate-heading report do not change the exit code.
 *
 * Usage: node validate-agent-files.mjs [root]
 *   root defaults to the current working directory.
 *
 * The pure functions are exported for scripts/validate-agent-files.test.mjs.
 * This file follows the pattern of scripts/e2e-failure-digest.mjs:
 * exported pure functions, Vitest coverage, explicit caps.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkKnowledge } from './lib/agent-knowledge.mjs';

import {
  countLines,
  measure,
  ROOT_AGENTS_MAX_BYTES,
  ROOT_AGENTS_MAX_LINES,
  ROOT_AGENTS_MAX_TOKENS,
} from './agent-budget.mjs';

export { countLines, ROOT_AGENTS_MAX_BYTES, ROOT_AGENTS_MAX_LINES };
export const NESTED_AGENTS_MAX_LINES = 100;
export const SKILL_MAX_LINES = 500;
export const SKILL_BODY_MAX_TOKENS = 5000;
export const DESCRIPTION_MAX_CHARS = 1024;
export const SKILL_NAME_MAX_CHARS = 64;

export const ALLOWED_FRONTMATTER_KEYS = new Set([
  'name',
  'description',
  'license',
  'compatibility',
  'metadata',
  'allowed-tools',
]);

export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const IGNORED_DIR_NAMES = new Set(['node_modules', '.git', 'worktrees']);

const FORBIDDEN_BASENAMES = new Set(['CLAUDE.md', 'GEMINI.md', 'MUSE.md']);
const FORBIDDEN_DIR_PREFIXES = [
  '.claude/',
  '.cursor/rules/',
  '.github/instructions/',
  'agents/path-rules/',
];
const FORBIDDEN_FILES = new Set([
  'scripts/sync-agent-config.mjs',
  '.github/copilot-instructions.md',
]);

// Prose check (f): agent files state rules directly. These files are
// checked in addition to every AGENTS.md and every local skill markdown
// file. Vendored skills keep their upstream text verbatim.
export const PROSE_CHECKED_FILES = new Set(['docs/DESIGN.md', 'docs/agent-config.md']);
export const VENDORED_SKILL_DIRS = ['.agents/skills/modern-web-guidance/'];

// Phrasings that record where a rule came from instead of stating it.
// Matched line by line outside fenced code blocks and inline code spans,
// so config literals such as a `compatibility_date` value stay allowed.
// Because matching is per line, "whitespace" below (`\s`) means spaces,
// tabs, and ideographic spaces, never a line break.
//
// English: workflow instructions in the present tense ("ask the user to
// confirm", "once the user confirms") do not match; decision verbs after
// "user" or "users" match in the past and present-perfect tenses, so UI
// prose must use the present tense ("when the user selects"). Both
// tenses come from EN_DECISION_VERBS. Dates match in ISO form, as
// month/day/year numbers, as written month names ("Dec 6, 2026",
// "6th December 2026"), and as Chinese year-month-day dates.
//
// Chinese: the word for "user", optional whitespace, an optional 已 or
// 已经 with optional whitespace after it, and then either a verb from
// ZH_REMARK_VERBS followed by a colon (full- or half-width) or an opening
// quotation mark (「 or “), each with optional whitespace before it, or
// directly by the completed-action particle 了; or a verb from
// ZH_RULING_VERBS on its own, since those verbs only ever record a
// decision. The word for "user" followed by a colon and an opening
// quotation mark (whitespace allowed before and after the colon) also
// matches. Labels and present-tense UI prose without those anchors (a
// user-name field, a regular-user role, "the user requests a refund")
// stay allowed. UI prose that uses a remark verb with 了, or quotes a
// button label right after one, also matches: describe UI behaviour
// without 了 and put button labels in inline code.
export const ZH_RULING_VERBS = ['拍板', '裁定', '敲定', '定夺'];
export const ZH_REMARK_VERBS = [
  // Quoting or stating a view.
  '原话',
  '表示',
  '指出',
  '回复',
  '强调',
  '重申',
  '补充',
  '纠正',
  '提出',
  '要求',
  '希望',
  '认为',
  '说',
  // Deciding, approving, or rejecting.
  '确认',
  '确定',
  '决定',
  '批准',
  '同意',
  '认可',
  '采纳',
  '答应',
  '授权',
  '裁决',
  '改判',
  '否决',
  '驳回',
  '拒绝',
  ...ZH_RULING_VERBS,
  '定',
  // Choosing.
  '选定',
  '选择',
  '选中',
  '指定',
  '选',
];
const ZH_REMARK_PATTERN = new RegExp(
  `用户\\s*(?:(?:已经|已)\\s*)?(?:(?:${ZH_REMARK_VERBS.join('|')})(?:\\s*[:：「“]|了)|${ZH_RULING_VERBS.join('|')})|用户\\s*[:：]\\s*[「“]`,
);

// Each entry is [simple past, past participle]; a single string is both.
export const EN_DECISION_VERBS = [
  ['chose', 'chosen'],
  'approved',
  'decided',
  'confirmed',
  'picked',
  'selected',
  'rejected',
  'ruled',
  'asked',
  'requested',
  'said',
  'wanted',
  'preferred',
];
const enForms = (index) =>
  EN_DECISION_VERBS.map((verb) => (Array.isArray(verb) ? verb[index] : verb)).join('|');
const EN_PAST = enForms(0);
// The user-decision and user-ruling phrases, written once. per-user skips
// a "per user" that starts one of them, so each phrase reports under one
// id and per-user hands off exactly what those two rules match.
const USER_DECISION_PHRASE = `users? (?:(?:has|have|had)\\s+(?:now\\s+)?(?:explicitly\\s+)?(?:${enForms(1)})|${EN_PAST})\\b`;
const USER_RULING_PHRASE = 'user rulings?\\b';
const EN_DECISION_PATTERN = new RegExp(`\\b${USER_DECISION_PHRASE}`, 'i');
const USER_RULING_PATTERN = new RegExp(`\\b${USER_RULING_PHRASE}`, 'i');
const PER_USER_PATTERN = new RegExp(
  `\\b(?:per (?:the )?(?!${USER_DECISION_PHRASE}|${USER_RULING_PHRASE})users?|at (?:the )?users?['’]s?\\s+(?:request|direction|insistence|suggestion|behest))\\b`,
  'i',
);

const MONTH_NAME =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const WRITTEN_DATE_PATTERN = new RegExp(
  [
    `\\b(?:${MONTH_NAME}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH_NAME}\\.?,?\\s+)(?:19|20)\\d{2}\\b`,
    '\\b\\d{1,2}/\\d{1,2}/(?:19|20)\\d{2}\\b',
    '(?:19|20)\\d{2}\\s*年\\s*\\d{1,2}\\s*月\\s*\\d{1,2}\\s*日',
  ].join('|'),
);

export const PROVENANCE_PATTERNS = [
  {
    id: 'user-ruling',
    pattern: USER_RULING_PATTERN,
    reason: 'records who decided the rule; state the rule itself',
  },
  {
    id: 'user-decision',
    pattern: EN_DECISION_PATTERN,
    reason:
      'past tense reads as a decision record; state the rule (or "Do not ..."), and describe UI behaviour in the present tense ("when the user selects")',
  },
  {
    id: 'per-user',
    pattern: PER_USER_PATTERN,
    reason: 'cites the user as the basis of a rule; state the rule itself',
  },
  {
    id: 'status-label',
    pattern: /[—–]\s*(?:confirmed|approved|decided)\b/i,
    reason: 'labels a rule with its decision status; state the rule itself',
  },
  {
    id: 'iso-date',
    pattern: /\b(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/,
    reason:
      'dates a rule; rules carry no decision dates (put dated config literals in inline code)',
  },
  {
    id: 'written-date',
    pattern: WRITTEN_DATE_PATTERN,
    reason: 'dates a rule; rules carry no decision dates',
  },
  {
    id: 'user-remark-zh',
    pattern: ZH_REMARK_PATTERN,
    reason: 'records a user decision or quotes a user remark; state the rule itself',
  },
  {
    id: 'pr-reference',
    pattern: /\b(?:PR|pull request)\s*#\d+/i,
    reason: 'cites a pull request as the basis of a rule; cite the deciding code or test instead',
  },
];

/**
 * Deterministic token estimate. The estimator
 * is deliberately conservative (it over-counts rather than under-counts):
 *  - each CJK / kana character counts as 1 token;
 *  - each run of letters, digits, or underscores counts as 1 token;
 *  - each remaining non-whitespace character counts as 1 token;
 *  - whitespace counts as 0.
 * The estimate is a budget guard, not a model tokenizer. The same
 * function is used by the tests.
 */
export function estimateTokens(text) {
  if (!text) return 0;
  const matches = text.match(
    /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu,
  );
  return matches === null ? 0 : matches.length;
}

export function countBytes(text) {
  return Buffer.byteLength(text, 'utf8');
}

function stripQuotes(value) {
  if (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  ) {
    return value.slice(1, -1);
  }
  return value;
}

/**
 * Parse YAML frontmatter at byte 0. Only flat `key: scalar` lines are
 * supported, which is the only shape the generic skills use. Returns
 * { ok, data, body, error }. `body` is the text after the closing
 * fence (or the whole text when parsing fails, so budget checks still
 * have something deterministic to measure).
 */
export function parseFrontmatter(text) {
  if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) {
    return {
      ok: false,
      data: null,
      body: text,
      error: 'frontmatter must start at byte 0 with ---',
    };
  }
  const lines = text.split('\n');
  let closeIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trimEnd() === '---') {
      closeIndex = i;
      break;
    }
  }
  if (closeIndex === -1) {
    return { ok: false, data: null, body: text, error: 'frontmatter has no closing ---' };
  }
  const data = {};
  for (let i = 1; i < closeIndex; i += 1) {
    const line = lines[i];
    if (line.trim() === '') continue;
    const match = /^([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/.exec(line);
    if (match === null) {
      return {
        ok: false,
        data: null,
        body: text,
        error: `frontmatter line ${i + 1} is not a flat key: value pair`,
      };
    }
    const key = match[1];
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      return { ok: false, data: null, body: text, error: `duplicate frontmatter key: ${key}` };
    }
    data[key] = stripQuotes(match[2].trim());
  }
  const body = lines.slice(closeIndex + 1).join('\n');
  return { ok: true, data, body, error: null };
}

/**
 * Walk `root`, returning { files, dirs } with POSIX relative paths.
 * Skips node_modules, .git, and worktrees directories at any depth.
 * Symlinks are not followed (statSync on a symlink entry is not
 * descended into; entries are classified by readdir file types).
 */
export function walkTree(root) {
  const files = [];
  const dirs = [];
  const visit = (dir, rel) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORED_DIR_NAMES.has(entry.name)) continue;
        const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
        dirs.push(childRel);
        visit(path.join(dir, entry.name), childRel);
      } else if (entry.isFile()) {
        const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
        files.push(childRel);
      }
    }
  };
  visit(root, '');
  return { files, dirs };
}

function readText(root, rel) {
  return readFileSync(path.join(root, rel), 'utf8');
}

function isMarkdown(rel) {
  return rel.endsWith('.md');
}

function checkBudgets(root, files, failures) {
  const counts = { agents: 0, skills: 0 };
  for (const rel of files) {
    const base = path.posix.basename(rel);
    if (base !== 'AGENTS.md' && base !== 'SKILL.md') continue;
    const text = readText(root, rel);
    const lines = countLines(text);
    if (base === 'AGENTS.md') {
      counts.agents += 1;
      if (rel === 'AGENTS.md') {
        if (!lines || lines > ROOT_AGENTS_MAX_LINES) {
          failures.push({
            check: 'budget',
            file: rel,
            message: `root AGENTS.md has ${lines} lines, max ${ROOT_AGENTS_MAX_LINES}`,
          });
        }
        const { bytes, tokens } = measure(text);
        if (tokens > ROOT_AGENTS_MAX_TOKENS) {
          failures.push({
            check: 'budget',
            file: rel,
            message: `root AGENTS.md has ${tokens} tokens, max ${ROOT_AGENTS_MAX_TOKENS}`,
          });
        }
        if (bytes > ROOT_AGENTS_MAX_BYTES) {
          failures.push({
            check: 'budget',
            file: rel,
            message: `root AGENTS.md has ${bytes} bytes, max ${ROOT_AGENTS_MAX_BYTES}`,
          });
        }
      } else if (lines > NESTED_AGENTS_MAX_LINES) {
        failures.push({
          check: 'budget',
          file: rel,
          message: `nested AGENTS.md has ${lines} lines, max ${NESTED_AGENTS_MAX_LINES}`,
        });
      }
    } else {
      counts.skills += 1;
      if (lines > SKILL_MAX_LINES) {
        failures.push({
          check: 'budget',
          file: rel,
          message: `SKILL.md has ${lines} lines, max ${SKILL_MAX_LINES}`,
        });
      }
      const parsed = parseFrontmatter(text);
      const body = parsed.ok ? parsed.body : text;
      const tokens = estimateTokens(body);
      if (tokens >= SKILL_BODY_MAX_TOKENS) {
        failures.push({
          check: 'budget',
          file: rel,
          message: `SKILL.md body has an estimated ${tokens} tokens, must be under ${SKILL_BODY_MAX_TOKENS}`,
        });
      }
    }
  }
  return counts;
}

function checkSkillFrontmatter(root, files, failures) {
  for (const rel of files) {
    if (path.posix.basename(rel) !== 'SKILL.md') continue;
    const text = readText(root, rel);
    const parsed = parseFrontmatter(text);
    if (!parsed.ok) {
      failures.push({ check: 'frontmatter', file: rel, message: parsed.error });
      continue;
    }
    const { data } = parsed;
    for (const key of Object.keys(data)) {
      if (!ALLOWED_FRONTMATTER_KEYS.has(key)) {
        failures.push({
          check: 'frontmatter',
          file: rel,
          message: `disallowed frontmatter key: ${key} (allowed: ${[...ALLOWED_FRONTMATTER_KEYS].join(', ')})`,
        });
      }
    }
    const folder = path.posix.basename(path.posix.dirname(rel));
    if (typeof data.name !== 'string' || data.name === '') {
      failures.push({
        check: 'frontmatter',
        file: rel,
        message: 'frontmatter name is required and non-empty',
      });
    } else {
      if (data.name !== folder) {
        failures.push({
          check: 'frontmatter',
          file: rel,
          message: `frontmatter name "${data.name}" does not equal folder name "${folder}"`,
        });
      }
      if (!SKILL_NAME_PATTERN.test(data.name)) {
        failures.push({
          check: 'frontmatter',
          file: rel,
          message: `frontmatter name "${data.name}" does not match ${SKILL_NAME_PATTERN}`,
        });
      }
      if (data.name.length > SKILL_NAME_MAX_CHARS) {
        failures.push({
          check: 'frontmatter',
          file: rel,
          message: `frontmatter name is ${data.name.length} chars, max ${SKILL_NAME_MAX_CHARS}`,
        });
      }
    }
    if (typeof data.description !== 'string' || data.description === '') {
      failures.push({
        check: 'frontmatter',
        file: rel,
        message: 'frontmatter description is required and non-empty',
      });
    } else if (data.description.length > DESCRIPTION_MAX_CHARS) {
      failures.push({
        check: 'frontmatter',
        file: rel,
        message: `frontmatter description is ${data.description.length} chars, max ${DESCRIPTION_MAX_CHARS}`,
      });
    }
  }
}

function checkForbiddenFiles(files, dirs, failures) {
  for (const rel of files) {
    const base = path.posix.basename(rel);
    if (FORBIDDEN_BASENAMES.has(base)) {
      failures.push({
        check: 'forbidden',
        file: rel,
        message: `forbidden tool-specific file present: ${base}`,
      });
    }
    if (FORBIDDEN_FILES.has(rel)) {
      failures.push({
        check: 'forbidden',
        file: rel,
        message: `forbidden tool-specific file present: ${rel}`,
      });
    }
    for (const prefix of FORBIDDEN_DIR_PREFIXES) {
      if (rel.startsWith(prefix)) {
        failures.push({
          check: 'forbidden',
          file: rel,
          message: `file inside forbidden tool-specific directory: ${prefix}`,
        });
        break;
      }
    }
  }
  for (const dir of dirs) {
    for (const prefix of FORBIDDEN_DIR_PREFIXES) {
      if (dir === prefix.slice(0, -1) || dir.startsWith(prefix)) {
        failures.push({
          check: 'forbidden',
          file: dir,
          message: `forbidden tool-specific directory present: ${prefix}`,
        });
        break;
      }
    }
  }
}

const PATH_LIKE_PATTERN =
  /\b(?:src|packages|scripts|contracts|e2e|docs|agents)\/[A-Za-z0-9_./-]*[A-Za-z0-9_]/g;
const DOT_AGENTS_PATTERN = /\.agents\/[A-Za-z0-9_./-]*[A-Za-z0-9_]/g;
const SKILL_RELATIVE_PATTERN = /\breferences\/[A-Za-z0-9_./-]*[A-Za-z0-9_]/g;

function cleanCandidate(raw) {
  let candidate = raw.replace(/[.,;:!?)"'\]]+$/, '');
  candidate = candidate.replace(/\/+$/, '');
  if (candidate === '') return null;
  if (candidate.includes('<') || candidate.includes('{') || candidate.includes('*')) return null;
  if (candidate.split('/').includes('..')) return null;
  return candidate;
}

export function extractPathCandidates(line, skillRoot = null) {
  // Do not validate the prefix of a template or glob as a standalone file.
  line = line.replace(/[\w./-]+\/(?:<[^>]*>|\{[^}]*\}|\*)[\w./*-]*/g, '');
  const candidates = [];
  for (const match of line.matchAll(PATH_LIKE_PATTERN)) {
    // A match immediately preceded by '.' is the tail of a hidden
    // directory path (e.g. `.agents/skills/...`); the scan is
    // root-relative and the leading dot is part of the real path.
    if (
      match.index > 0 &&
      /[./-]/.test(line[match.index - 1]) &&
      !/(?:^|[\s`])\.\/$/.test(line.slice(0, match.index))
    )
      continue;
    const candidate = cleanCandidate(match[0]);
    if (candidate !== null) candidates.push(candidate);
  }
  for (const match of line.matchAll(DOT_AGENTS_PATTERN)) {
    // Only a root-relative .agents/ mention counts: a match preceded
    // by a word character, '.', '/', or '-' is a suffix of a longer
    // path (e.g. `foo.agents/...`), not a root-relative path. The
    // rooted-pattern loop above already skipped the `agents/...`
    // tail of a `.agents/...` mention, so a valid mention yields
    // exactly one candidate here.
    if (match.index > 0 && /[A-Za-z0-9_./-]/.test(line[match.index - 1])) continue;
    const candidate = cleanCandidate(match[0]);
    if (candidate !== null) candidates.push(candidate);
  }
  if (skillRoot !== null) {
    for (const match of line.matchAll(SKILL_RELATIVE_PATTERN)) {
      // A bare references/... mention is relative to the skill root,
      // not to the mentioning file's own directory: a reference file
      // in references/ means its sibling by the same form. A match
      // preceded by a word character, '.', '/', or '-' is a suffix
      // of a longer path, not a bare skill-relative mention.
      if (match.index > 0 && /[A-Za-z0-9_./-]/.test(line[match.index - 1])) continue;
      const cleaned = cleanCandidate(match[0]);
      if (cleaned === null) continue;
      candidates.push(skillRoot === '' ? cleaned : `${skillRoot}/${cleaned}`);
    }
  }
  return candidates;
}

function skillRootForFile(rel, skillRoots) {
  const dir = path.posix.dirname(rel);
  let best = null;
  for (const root of skillRoots) {
    if (dir === root || dir.startsWith(`${root}/`)) {
      if (best === null || root.length > best.length) best = root;
    }
  }
  if (best !== null) return best === '.' ? '' : best;
  const agentsMatch = /^\.agents\/skills\/[^/]+/.exec(rel);
  return agentsMatch === null ? null : agentsMatch[0];
}

function projectScripts(root, files) {
  const scripts = new Map();
  for (const file of files) {
    if (file !== 'package.json' && !/^packages\/[^/]+\/package\.json$/.test(file)) continue;
    const manifest = JSON.parse(readText(root, file));
    scripts.set(
      file === 'package.json' ? '' : manifest.name,
      new Set(Object.keys(manifest.scripts ?? {})),
    );
  }
  return scripts;
}

function checkCommands(code, scripts, report) {
  const command =
    /\b(?:pnpm|npm)\s+(?:--filter\s+((?:@[\w.-]+\/)?[\w-]+)\s+)?run\s+(?:--silent\s+)?([\w:][\w.:-]*)(?=\s|$|[;&|])/g;
  for (const [, scope = '', name] of code.matchAll(command)) {
    if (!scripts.get(scope)?.has(name))
      report('missing-command', `unknown script: ${scope || 'root'} ${name}`);
  }
}

function reportGroup(rel) {
  if (rel.startsWith('docs/archive/')) return 'archive';
  if (VENDORED_SKILL_DIRS.some((dir) => rel.startsWith(dir))) return 'vendor';
  return null;
}

function scanDeadReferences(root, files, failures, warnings, reports) {
  const scripts = projectScripts(root, files);
  const skillRoots = new Set(
    files
      .filter((rel) => path.posix.basename(rel) === 'SKILL.md')
      .map((rel) => path.posix.dirname(rel)),
  );
  for (const rel of files) {
    if (!isMarkdown(rel)) continue;
    const text = readText(root, rel);
    const skillRoot = skillRootForFile(rel, skillRoots);
    const maintained = isProseChecked(rel);
    const group = reportGroup(rel);
    if (group) reports[group].files++;
    let fenced = false;
    const lines = text.split('\n');
    lines.forEach((line, index) => {
      if (/^\s*```/.test(line)) fenced = !fenced;
      const report = (check, message, explicit = true) => {
        const destination = group
          ? reports[group].findings
          : maintained && explicit
            ? failures
            : warnings;
        destination.push({ check, file: rel, line: index + 1, message });
      };
      const code =
        fenced || /^\s*(?:corepack )?(?:pnpm|npm|node|bash|sh)\s/.test(line)
          ? [line]
          : Array.from(line.matchAll(/`([^`]+)`/g), (match) => match[1]);
      const explicit = new Set();
      for (const snippet of code) {
        if (maintained || group) checkCommands(snippet, scripts, report);
        for (const candidate of extractPathCandidates(snippet, skillRoot)) explicit.add(candidate);
        if (skillRoot) {
          for (const [, script] of snippet.matchAll(
            /^(?:node|bash|sh)\s+([\w.-]+\.(?:mjs|js|sh))\b/g,
          )) {
            explicit.add(`${skillRoot}/scripts/${script}`);
          }
        }
      }
      const links = new Set();
      const prose = line.replace(/\]\(([\w./-]+)(?:#[^)]*)?\)/g, (match, link) => {
        if (!maintained || link.startsWith('/')) return match;
        const target = path.posix.join(path.posix.dirname(rel), link);
        if (!target.startsWith('../')) links.add(target);
        return ']';
      });
      const paths = new Set([...extractPathCandidates(prose, skillRoot), ...explicit, ...links]);
      for (const candidate of paths) {
        if (candidate === 'packages/web/dist') continue;
        if (statSync(path.join(root, candidate), { throwIfNoEntry: false })) continue;
        if (
          !links.has(candidate) &&
          skillRoot &&
          candidate.startsWith('scripts/') &&
          statSync(path.join(root, skillRoot, candidate), { throwIfNoEntry: false })
        )
          continue;
        report(
          'dead-reference',
          `mentioned path does not exist: ${candidate}`,
          links.has(candidate) ||
            (explicit.has(candidate) && Boolean(path.posix.extname(candidate))),
        );
      }
    });
  }
}

/**
 * Blank out fenced code blocks and inline code spans, keeping one output
 * line per input line so reported line numbers stay exact.
 */
export function maskCode(text) {
  // CommonMark fences: an opening fence is indented at most three spaces
  // and may carry an info string; it closes only on a bare run of the
  // same character at least as long as the opening run, so a ``` line
  // inside a ```` block stays code.
  let fence = null;
  return text.split('\n').map((line) => {
    if (fence === null) {
      const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (opening !== null) {
        fence = opening[1];
        return '';
      }
      return line.replace(/(`+)[^`]*?\1/g, (span) => ' '.repeat(span.length));
    }
    const closing = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
    if (closing !== null && closing[1][0] === fence[0] && closing[1].length >= fence.length) {
      fence = null;
    }
    return '';
  });
}

/** Return every provenance phrasing in `text` as { line, id, reason, excerpt }. */
export function findProvenancePhrasing(text) {
  const hits = [];
  maskCode(text).forEach((line, index) => {
    for (const { id, pattern, reason } of PROVENANCE_PATTERNS) {
      const match = pattern.exec(line);
      if (match !== null) hits.push({ line: index + 1, id, reason, excerpt: match[0] });
    }
  });
  return hits;
}

export function isProseChecked(rel) {
  if (VENDORED_SKILL_DIRS.some((dir) => rel.startsWith(dir))) return false;
  if (PROSE_CHECKED_FILES.has(rel)) return true;
  const base = path.posix.basename(rel);
  if (base === 'AGENTS.md' || base === 'SKILL.md') return true;
  return rel.startsWith('.agents/skills/') && isMarkdown(rel);
}

function checkProvenance(root, files, failures) {
  for (const rel of files) {
    if (!isProseChecked(rel)) continue;
    for (const hit of findProvenancePhrasing(readText(root, rel))) {
      failures.push({
        check: 'provenance',
        file: rel,
        line: hit.line,
        message: `${hit.id} "${hit.excerpt}": ${hit.reason}`,
      });
    }
  }
}

function findDuplicateHeadings(root, files) {
  const byHeading = new Map();
  for (const rel of files) {
    if (!isMarkdown(rel)) continue;
    const text = readText(root, rel);
    for (const line of text.split('\n')) {
      const match = /^# ([^#].*)$/.exec(line);
      if (match === null) continue;
      const heading = match[1].trim().replace(/\s+/g, ' ');
      const key = heading.toLowerCase();
      if (!byHeading.has(key)) byHeading.set(key, { heading, files: new Set() });
      byHeading.get(key).files.add(rel);
    }
  }
  const report = [];
  for (const { heading, files: seen } of byHeading.values()) {
    if (seen.size >= 2) {
      report.push({ heading, files: [...seen].sort() });
    }
  }
  report.sort((a, b) => a.heading.localeCompare(b.heading));
  return report;
}

/**
 * Validate the tree at `root`. Returns { failures, warnings,
 * duplicateHeadings, counts }. Failures come only from the budget,
 * frontmatter, forbidden-file, and provenance checks. A missing root AGENTS.md is
 * a budget-check failure: the generic set requires a root global file.
 */
export function validate(root) {
  const failures = [];
  const warnings = [];
  const reports = { archive: { files: 0, findings: [] }, vendor: { files: 0, findings: [] } };
  const { files, dirs } = walkTree(root);
  if (!files.includes('AGENTS.md')) {
    failures.push({ check: 'budget', file: 'AGENTS.md', message: 'root AGENTS.md is missing' });
  }
  const counts = checkBudgets(root, files, failures);
  checkSkillFrontmatter(root, files, failures);
  checkForbiddenFiles(files, dirs, failures);
  checkProvenance(root, files, failures);
  checkKnowledge(files, (file) => readText(root, file), failures);
  scanDeadReferences(root, files, failures, warnings, reports);
  const duplicateHeadings = findDuplicateHeadings(root, files);
  return {
    failures,
    warnings,
    reports,
    duplicateHeadings,
    counts: { ...counts, files: files.length, markdownFiles: files.filter(isMarkdown).length },
  };
}

function printSection(title, entries, format) {
  console.log(`\n${title}`);
  if (entries.length === 0) {
    console.log('  (none)');
    return;
  }
  for (const entry of entries) console.log(`  ${format(entry)}`);
}

function main() {
  const rootArg = process.argv[2];
  const root = path.resolve(rootArg ?? process.cwd());
  const result = validate(root);
  printSection(
    'FAILURES (budget / frontmatter / forbidden files / provenance / references / commands):',
    result.failures,
    (f) => `${f.check}: ${f.line === undefined ? f.file : `${f.file}:${f.line}`}: ${f.message}`,
  );
  printSection(
    'WARNINGS (dead references; do not change the exit code):',
    result.warnings,
    (w) => `${w.file}:${w.line}: ${w.message}`,
  );
  for (const [group, { files, findings }] of Object.entries(result.reports)) {
    console.log(
      `${group}: ${files} Markdown file(s), ${findings.length} reference finding(s) (report only)`,
    );
  }
  printSection(
    'DUPLICATE TOP-LEVEL HEADINGS (report only; exit code unchanged):',
    result.duplicateHeadings,
    (d) => `"${d.heading}" in ${d.files.join(', ')}`,
  );
  console.log(
    `\nChecked ${result.counts.files} files (${result.counts.markdownFiles} markdown, ${result.counts.agents} AGENTS.md, ${result.counts.skills} SKILL.md): ` +
      `${result.failures.length} failure(s), ${result.warnings.length} warning(s), ` +
      `${result.duplicateHeadings.length} duplicate-heading group(s).`,
  );
  if (result.failures.length > 0) {
    console.log('RESULT: FAIL');
    process.exitCode = 1;
  } else {
    console.log('RESULT: PASS');
  }
}

const invokedPath = process.argv[1] === undefined ? '' : path.resolve(process.argv[1]);
const modulePath = fileURLToPath(import.meta.url);
if (invokedPath === modulePath) main();
