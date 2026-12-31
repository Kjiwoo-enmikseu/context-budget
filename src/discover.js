import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { estimateTokens } from './tokens.js';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', 'vendor', 'coverage', 'target']);

/** Project-root instruction files that clients inject on every turn. */
const ROOT_ALWAYS = [
  ['AGENTS.md', 'agents'],
  ['CLAUDE.md', 'claude'],
  ['GEMINI.md', 'gemini'],
  ['.cursorrules', 'cursor-legacy'],
  ['.windsurfrules', 'windsurf-legacy'],
  ['.clinerules', 'cline'],
  ['.github/copilot-instructions.md', 'copilot'],
];

/** User-level files loaded in every session, regardless of project. */
const USER_ALWAYS = [
  ['~/.claude/CLAUDE.md', 'user:claude'],
  ['~/.codex/AGENTS.md', 'user:codex'],
  ['~/.gemini/GEMINI.md', 'user:gemini'],
  ['~/.config/opencode/AGENTS.md', 'user:opencode'],
];

export function expandHome(p) {
  if (!p.startsWith('~')) return p;
  return path.join(os.homedir(), p.slice(1));
}

export function defaultSkillDirs() {
  return ['~/.claude/skills', '~/.agents/skills', '~/.codebuddy/skills', '~/.codex/skills'].map(expandHome);
}

function readFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { data: {}, body: text };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    data[kv[1]] = value;
  }
  return { data, body: text.slice(m[0].length) };
}

function makeEntry(absPath, rel, kind, always, reason, extra = {}) {
  const text = fs.readFileSync(absPath, 'utf8');
  return {
    path: absPath,
    rel,
    kind,
    always,
    reason,
    text,
    tokens: estimateTokens(text),
    lines: text.split(/\r?\n/).length,
    ...extra,
  };
}

function classifyCursorRule(absPath, rel) {
  const text = fs.readFileSync(absPath, 'utf8');
  const { data, body } = readFrontmatter(text);
  const always = String(data.alwaysApply || '').toLowerCase() === 'true';
  const globs = data.globs || data.glob || '';
  let reason;
  if (always) reason = 'alwaysApply: true';
  else if (globs) reason = `globs: ${globs}`;
  else if (data.description) reason = 'description only (agent-requested)';
  else reason = 'no alwaysApply, globs, or description';
  return { always, reason, body };
}

function classifyWindsurfRule(absPath) {
  const text = fs.readFileSync(absPath, 'utf8');
  const { data } = readFrontmatter(text);
  const trigger = String(data.trigger || '').toLowerCase();
  if (trigger === 'always_on') return { always: true, reason: 'trigger: always_on' };
  return { always: false, reason: trigger ? `trigger: ${trigger}` : 'no trigger (manual)' };
}

function classifyCopilotInstruction(absPath) {
  const text = fs.readFileSync(absPath, 'utf8');
  const { data } = readFrontmatter(text);
  const applyTo = data.applyTo || '';
  if (applyTo === '**' || applyTo === '**/*') return { always: true, reason: `applyTo: ${applyTo}` };
  return { always: false, reason: applyTo ? `applyTo: ${applyTo}` : 'no applyTo' };
}

/**
 * Walk a project and collect always-on and conditional instruction files.
 * @param {string} root project root
 * @param {{global?: boolean, skills?: boolean}} opts
 */
export function discoverContext(root, opts = {}) {
  const absRoot = path.resolve(root);
  const files = [];

  for (const [rel, kind] of ROOT_ALWAYS) {
    const p = path.join(absRoot, rel);
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) continue;
    files.push(makeEntry(p, rel, kind, true, 'project root'));
  }

  // .clinerules directory: every markdown file is loaded by the client
  const clinerulesDir = path.join(absRoot, '.clinerules');
  if (fs.existsSync(clinerulesDir) && fs.statSync(clinerulesDir).isDirectory()) {
    for (const name of fs.readdirSync(clinerulesDir).sort()) {
      if (!name.endsWith('.md')) continue;
      const p = path.join(clinerulesDir, name);
      files.push(makeEntry(p, path.join('.clinerules', name), 'cline', true, '.clinerules directory'));
    }
  }

  // Cursor project rules
  const cursorRulesDir = path.join(absRoot, '.cursor', 'rules');
  if (fs.existsSync(cursorRulesDir)) {
    for (const name of fs.readdirSync(cursorRulesDir).sort()) {
      if (!/\.(mdc|md)$/.test(name)) continue;
      const p = path.join(cursorRulesDir, name);
      if (!fs.statSync(p).isFile()) continue;
      const rel = path.join('.cursor', 'rules', name);
      const { always, reason } = classifyCursorRule(p, rel);
      files.push(makeEntry(p, rel, 'cursor-rule', always, reason));
    }
  }

  // Windsurf rules
  const windsurfDir = path.join(absRoot, '.windsurf', 'rules');
  if (fs.existsSync(windsurfDir)) {
    for (const name of fs.readdirSync(windsurfDir).sort()) {
      if (!name.endsWith('.md')) continue;
      const p = path.join(windsurfDir, name);
      const rel = path.join('.windsurf', 'rules', name);
      const { always, reason } = classifyWindsurfRule(p);
      files.push(makeEntry(p, rel, 'windsurf-rule', always, reason));
    }
  }

  // Copilot path-scoped instructions
  const copilotDir = path.join(absRoot, '.github', 'instructions');
  if (fs.existsSync(copilotDir)) {
    for (const name of fs.readdirSync(copilotDir).sort()) {
      if (!name.endsWith('.md')) continue;
      const p = path.join(copilotDir, name);
      const rel = path.join('.github', 'instructions', name);
      const { always, reason } = classifyCopilotInstruction(p);
      files.push(makeEntry(p, rel, 'copilot-instruction', always, reason));
    }
  }

  // Nested AGENTS.md / CLAUDE.md are only loaded when working inside that directory
  const nested = [];
  const walk = (dir, depth) => {
    if (depth > 4) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (SKIP_DIRS.has(e.name) || e.name.startsWith('.')) continue;
      const sub = path.join(dir, e.name);
      for (const name of ['AGENTS.md', 'CLAUDE.md']) {
        const p = path.join(sub, name);
        if (fs.existsSync(p) && fs.statSync(p).isFile()) {
          const rel = path.relative(absRoot, p).split(path.sep).join('/');
          nested.push(makeEntry(p, rel, 'nested', false, 'only loaded when working in that directory'));
        }
      }
      walk(sub, depth + 1);
    }
  };
  walk(absRoot, 0);
  files.push(...nested);

  // User-level files
  if (opts.global) {
    for (const [tpl, kind] of USER_ALWAYS) {
      const p = expandHome(tpl);
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        files.push(makeEntry(p, tpl, kind, true, 'user-level'));
      }
    }
  }

  const skills = opts.skills || opts.global ? discoverSkillMetadata() : { dirs: [], skills: [], tokens: 0 };

  return { root: absRoot, files, skills };
}

/** name + description of each installed SKILL.md, since that metadata is injected every turn. */
export function discoverSkillMetadata(dirs = defaultSkillDirs()) {
  const found = [];
  const usedDirs = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    usedDirs.push(dir);
    for (const name of fs.readdirSync(dir).sort()) {
      const p = path.join(dir, name, 'SKILL.md');
      if (!fs.existsSync(p)) continue;
      const { data } = readFrontmatter(fs.readFileSync(p, 'utf8'));
      const meta = [data.name || name, data.description || ''].join('\n').trim();
      found.push({ name: data.name || name, tokens: estimateTokens(meta), file: p });
    }
  }
  return { dirs: usedDirs, skills: found, tokens: found.reduce((a, s) => a + s.tokens, 0) };
}
