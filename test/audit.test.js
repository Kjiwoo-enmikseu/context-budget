import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { discoverContext } from '../src/discover.js';
import { runAudit, RULES } from '../src/audit.js';

function tmpProject(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxbudget-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return root;
}

function auditOf(files) {
  const root = tmpProject(files);
  try {
    const discovery = discoverContext(root);
    return { root, ...runAudit(discovery), discovery };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('RULES declares CT01–CT06', () => {
  assert.deepEqual(RULES.map((r) => r.id), ['CT01', 'CT02', 'CT03', 'CT04', 'CT05', 'CT06']);
});

test('clean project has no findings and counts tokens', () => {
  const res = auditOf({ 'AGENTS.md': '# Rules\n\nUse pnpm for everything. Keep functions short.\n' });
  assert.equal(res.findings.length, 0, JSON.stringify(res.findings));
  assert.equal(res.summary.filesAlways, 1);
  assert.ok(res.summary.alwaysTokens > 5);
});

test('only always-on files count; conditional rules are reported separately', () => {
  const res = auditOf({
    'AGENTS.md': 'Use pnpm for everything. Keep functions short.\n',
    '.cursor/rules/style.mdc': '---\ndescription: style\nalwaysApply: true\n---\nUse 2 spaces.\n',
    '.cursor/rules/tests.mdc': '---\ndescription: tests\nglobs: "**/*.test.ts"\n---\nUse vitest.\n',
    '.github/instructions/x.instructions.md': '---\napplyTo: "src/**"\n---\nUse msw.\n',
  });
  assert.equal(res.summary.filesAlways, 2);
  assert.equal(res.summary.filesConditional, 2);
  const cond = res.files.filter((f) => !f.always).map((f) => f.rel).sort();
  assert.deepEqual(cond, ['.cursor/rules/tests.mdc', '.github/instructions/x.instructions.md']);
});

test('CT01 finds duplicated lines across AGENTS.md and CLAUDE.md', () => {
  const line = 'ALWAYS run pnpm install before starting and never use npm or yarn for this repo.';
  const res = auditOf({
    'AGENTS.md': `${line}\nKeep components pure and put side effects in hooks.\n`,
    'CLAUDE.md': `${line}\n`,
  });
  const f = res.findings.find((x) => x.ruleId === 'CT01');
  assert.ok(f, JSON.stringify(res.findings));
  assert.match(f.message, /also appear in AGENTS\.md/);
});

test('CT02 flags two package managers, ignoring negated mentions', () => {
  const conflict = auditOf({
    'AGENTS.md': 'Run `pnpm install` and `pnpm test`.\n',
    'CLAUDE.md': 'Run `npm install` and `npm test`.\n',
  });
  assert.ok(conflict.findings.some((f) => f.ruleId === 'CT02'));

  const negated = auditOf({
    'AGENTS.md': 'Always run `pnpm install`.\n',
    'CLAUDE.md': 'Do not use npm or yarn; the lockfile is pnpm-only.\n',
  });
  assert.equal(negated.findings.some((f) => f.ruleId === 'CT02'), false);
});

test('CT03 reports stale paths and ignores fenced examples and existing paths', () => {
  const res = auditOf({
    'src/app.ts': 'x',
    'AGENTS.md': [
      'Read `src/app.ts` and `docs/missing.md`.',
      '',
      '```',
      'tree/with/missing/example.ts',
      '```',
      '',
      'Run `bash scripts/tool.sh` for placeholder commands.',
    ].join('\n'),
  });
  const st = res.findings.filter((f) => f.ruleId === 'CT03');
  assert.equal(st.length, 1, JSON.stringify(st));
  assert.match(st[0].message, /docs\/missing\.md/);
});

test('CT04 and CT06 fire on a large, code-heavy always-on file', () => {
  const code = '```js\n' + Array.from({ length: 320 }, (_, i) => `const value${i} = compute(${i});`).join('\n') + '\n```';
  const res = auditOf({ 'AGENTS.md': `# Big\n\n${code}\n` });
  assert.ok(res.findings.some((f) => f.ruleId === 'CT04'));
  assert.ok(res.findings.some((f) => f.ruleId === 'CT06'));
});

test('CT05 fires on emphasis inflation only past the threshold', () => {
  const hot = auditOf({ 'AGENTS.md': Array.from({ length: 10 }, () => 'You MUST never do this, it is CRITICAL.').join('\n') });
  assert.ok(hot.findings.some((f) => f.ruleId === 'CT05'));
  const calm = auditOf({ 'AGENTS.md': 'You MUST run tests. Please keep functions small.\n' });
  assert.equal(calm.findings.some((f) => f.ruleId === 'CT05'), false);
});

test('CLI: json is valid, html is written, fail-on gates exit code', () => {
  const root = tmpProject({ 'AGENTS.md': 'Run `npm install` then `pnpm install` in docs/missing.md.\n' });
  const bin = path.resolve('bin/context-budget.js');
  try {
    const json = execFileSync(process.execPath, [bin, root, '--format', 'json', '--fail-on', 'none'], { encoding: 'utf8' });
    const parsed = JSON.parse(json);
    assert.equal(parsed.tool, 'context-budget');
    assert.ok(parsed.summary.alwaysTokens > 0);

    const out = path.join(root, 'report.html');
    execFileSync(process.execPath, [bin, root, '--format', 'html', '-o', out, '--fail-on', 'none'], { encoding: 'utf8' });
    assert.match(fs.readFileSync(out, 'utf8'), /Context budget/);

    let code = 0;
    try {
      execFileSync(process.execPath, [bin, root, '--fail-on', 'warning'], { encoding: 'utf8' });
    } catch (err) {
      code = err.status;
    }
    assert.equal(code, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CLI: rejects invalid fail-on, missing option values and file paths', () => {
  const root = tmpProject({ 'AGENTS.md': 'Run npm test.\n' });
  const bin = path.resolve('bin/context-budget.js');
  const bad = [
    [root, '--fail-on', 'bogus'],
    [root, '--fail-on'],
    [root, '--format'],
    [path.join(root, 'AGENTS.md')],
  ];
  try {
    for (const args of bad) {
      const r = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
      assert.equal(r.status, 2, `expected exit 2 for ${args.join(' ')}`);
    }
    const json = execFileSync(process.execPath, [bin, root, '-f', 'json', '--fail-on', 'none', '-o', path.join(root, 'r.json')], { encoding: 'utf8' });
    assert.equal(json.trim(), '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
