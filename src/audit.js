import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens } from './tokens.js';

export const RULES = [
  { id: 'CT01', name: 'duplicate-instructions', defaultSeverity: 'warning', description: 'The same instruction appears in more than one always-on file (e.g. AGENTS.md and CLAUDE.md), so you pay for it twice every turn.' },
  { id: 'CT02', name: 'conflicting-package-manager', defaultSeverity: 'warning', description: 'Always-on files tell the agent to use more than one package manager (npm, pnpm, yarn, bun).' },
  { id: 'CT03', name: 'stale-path-references', defaultSeverity: 'warning', description: 'Files or directories referenced by an always-on file do not exist in the project.' },
  { id: 'CT04', name: 'oversized-always-on-file', defaultSeverity: 'warning', description: 'An always-on file is large enough to be worth splitting; reference material belongs in a linked doc, not in every prompt.' },
  { id: 'CT05', name: 'emphasis-inflation', defaultSeverity: 'info', description: 'Many ALL-CAPS imperatives (MUST, NEVER, CRITICAL) in always-on text; beyond a point emphasis stops meaning anything.' },
  { id: 'CT06', name: 'code-heavy-always-on', defaultSeverity: 'info', description: 'A large share of an always-on file is fenced code that is rarely needed on most turns.' },
];

const EMPHASIS_WORDS = /\b(MUST|NEVER|ALWAYS|CRITICAL|IMPORTANT|ESSENTIAL|REQUIRED|STRICTLY|DO NOT)\b/g;
const RUNNABLE_FENCE_LANGS = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'shellsession', 'cmd', 'powershell', 'ps1']);
const PLACEHOLDER_BASENAMES = /^(tool|script|example|sample|demo|foo|bar|baz|your[-_]?file)\.(sh|bash|zsh|py|js|mjs|cjs|ts|tsx|md|json|yaml|yml|toml)$/i;

function finding(ruleId, file, line, message, suggestion, severity) {
  const rule = RULES.find((r) => r.id === ruleId);
  return {
    ruleId,
    ruleName: rule.name,
    severity: severity || rule.defaultSeverity,
    file: file ? file.rel : '(project)',
    line: line || 1,
    message,
    suggestion: suggestion || '',
  };
}

export function lineOf(text, needle) {
  const idx = text.indexOf(needle);
  if (idx === -1) return 1;
  return text.slice(0, idx).split(/\r?\n/).length;
}

/** Blank out fenced blocks unless they are runnable shell code (keeps line numbers). */
export function maskIllustrativeFences(text) {
  const out = [];
  let fence = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
    if (m) {
      if (!fence) { fence = { marker: m[1][0], lang: (m[2] || '').toLowerCase() }; out.push(line); continue; }
      if (m[1][0] === fence.marker) { fence = null; out.push(line); continue; }
    }
    if (fence && !RUNNABLE_FENCE_LANGS.has(fence.lang)) { out.push(''); continue; }
    out.push(line);
  }
  return out.join('\n');
}

/** Return fenced-code blocks with their language and token totals. */
export function splitFences(text) {
  const blocks = [];
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
    if (m) {
      if (!current) { current = { lang: (m[2] || '').toLowerCase(), lines: [] }; continue; }
      blocks.push({ lang: current.lang, text: current.lines.join('\n') });
      current = null;
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) blocks.push({ lang: current.lang, text: current.lines.join('\n') });
  return blocks;
}

const PM_RE = /\b(npm|pnpm|yarn|bun)\s+(?:install|i|add|run|ci|exec|dlx|test|x|create)\b/g;
const NEGATION_RE = /\b(?:not|don'?t|never|avoid|instead of|rather than|deprecated|migrat\w*)\b|不要|别用|不再|改用/i;

export function runAudit(discovery) {
  const { files } = discovery;
  const always = files.filter((f) => f.always);
  const findings = [];

  // CT01 duplicate lines between always-on files
  const lineSets = always.map((f) => {
    const set = new Map();
    for (const raw of f.text.split(/\r?\n/)) {
      const norm = raw.replace(/\s+/g, ' ').trim().toLowerCase();
      if (norm.length < 25 || /^[-|:\s]+$/.test(norm)) continue;
      if (!set.has(norm)) set.set(norm, raw.trim());
    }
    return set;
  });
  for (let i = 0; i < always.length; i++) {
    for (let j = i + 1; j < always.length; j++) {
      let tokens = 0;
      let count = 0;
      let sample = null;
      for (const [norm, original] of lineSets[i]) {
        if (lineSets[j].has(norm)) {
          tokens += estimateTokens(original);
          count++;
          if (!sample) sample = original;
        }
      }
      if (count === 0) continue;
      findings.push(finding('CT01', always[j], lineOf(always[j].text, sample),
        `${count} line(s) (≈${tokens} tokens) in ${always[j].rel} also appear in ${always[i].rel}.`,
        'Keep each instruction in one file and let the other point to it, or merge the two files.',
        tokens >= 40 ? 'warning' : 'info'));
    }
  }

  // CT02 conflicting package managers
  const pmHits = new Map(); // manager -> Set(rel)
  for (const f of always) {
    for (const line of f.text.split(/\r?\n/)) {
      if (NEGATION_RE.test(line)) continue;
      for (const m of line.matchAll(PM_RE)) {
        if (!pmHits.has(m[1])) pmHits.set(m[1], new Set());
        pmHits.get(m[1]).add(f.rel);
      }
    }
  }
  if (pmHits.size > 1) {
    const detail = [...pmHits.entries()].map(([pm, set]) => `${pm} (${[...set].join(', ')})`).join('; ');
    findings.push(finding('CT02', always[0], 1,
      `Always-on files invoke more than one package manager: ${detail}.`,
      'State one package manager for this project; move migration notes out of always-on context.'));
  }

  // CT03 stale paths referenced from project files
  for (const f of always) {
    if (!f.path.startsWith(discovery.root)) continue;
    const masked = maskIllustrativeFences(f.text);
    for (const m of masked.matchAll(/`([^`\n]{3,80})`/g)) {
      const ref = m[1].trim();
      if (!/^[\w.@-]+(?:\/[\w.@-]+)+\/?$/.test(ref)) continue;
      if (ref.includes('://')) continue;
      if (/[<>{}*$]/.test(ref)) continue;
      if (!/\.[A-Za-z0-9]{1,8}$/.test(ref) && !/^(src|docs|scripts|tests?|packages?|app|lib|config)\//.test(ref)) continue;
      if (PLACEHOLDER_BASENAMES.test(path.basename(ref))) continue;
      const abs = path.join(discovery.root, ref);
      if (fs.existsSync(abs)) continue;
      findings.push(finding('CT03', f, lineOf(f.text, m[0]),
        `\`${ref}\` does not exist under the project root.`,
        'Fix the path, or delete the reference — a stale path in always-on text sends the agent looking for a file that is not there.'));
    }
  }

  // CT04 oversized always-on file
  for (const f of always) {
    if (f.tokens >= 1500 || f.lines >= 300) {
      findings.push(finding('CT04', f, 1,
        `${f.rel} is ~${f.tokens} tokens (${f.lines} lines) of always-on context.`,
        'Move reference material into a linked doc and keep only the rules that apply to every task.'));
    }
  }

  // CT05 emphasis inflation
  let emphasis = 0;
  let totalLines = 0;
  for (const f of always) {
    emphasis += (f.text.match(EMPHASIS_WORDS) || []).length;
    totalLines += f.lines;
  }
  if (emphasis >= 15 || (emphasis >= 6 && emphasis / Math.max(totalLines, 1) > 1 / 12)) {
    findings.push(finding('CT05', always[0], 1,
      `${emphasis} ALL-CAPS imperatives (MUST, NEVER, CRITICAL…) across ${totalLines} lines of always-on text.`,
      'Keep caps for the two or three rules that actually matter; restate the rest as plain sentences or tests.'));
  }

  // CT06 code-heavy always-on files
  for (const f of always) {
    const blocks = splitFences(f.text);
    const codeTokens = blocks.reduce((sum, b) => sum + estimateTokens(b.text), 0);
    if (codeTokens >= 400 && codeTokens / Math.max(f.tokens, 1) >= 0.4) {
      findings.push(finding('CT06', f, 1,
        `${Math.round((codeTokens / f.tokens) * 100)}% of ${f.rel} (~${codeTokens} tokens) is fenced code.`,
        'Keep only snippets that are needed on almost every turn; link the rest.'));
    }
  }

  const totalAlwaysTokens = always.reduce((a, f) => a + f.tokens, 0);
  const conditional = files.filter((f) => !f.always);

  return {
    findings,
    summary: {
      root: discovery.root,
      filesAlways: always.length,
      filesConditional: conditional.length,
      alwaysTokens: totalAlwaysTokens,
      conditionalTokens: conditional.reduce((a, f) => a + f.tokens, 0),
      skillTokens: discovery.skills.tokens,
      skillCount: discovery.skills.skills.length,
      counts: {
        error: findings.filter((x) => x.severity === 'error').length,
        warning: findings.filter((x) => x.severity === 'warning').length,
        info: findings.filter((x) => x.severity === 'info').length,
      },
    },
    files: files.map((f) => ({ rel: f.rel, kind: f.kind, always: f.always, reason: f.reason, tokens: f.tokens, lines: f.lines }))
      .sort((a, b) => Number(b.always) - Number(a.always) || b.tokens - a.tokens),
  };
}
