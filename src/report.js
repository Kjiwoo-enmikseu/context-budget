import { percentOfWindow } from './tokens.js';

const C = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
  red: '\x1b[31m', yellow: '\x1b[33m', green: '\x1b[32m', cyan: '\x1b[36m', blue: '\x1b[34m',
};

function colorize(text, color, enabled) {
  return enabled ? `${color}${text}${C.reset}` : text;
}

function fmt(n) {
  return Number(n).toLocaleString('en-US');
}

export function toJsonReport(discovery, audit, meta) {
  return JSON.stringify({
    tool: 'context-budget',
    version: meta.version,
    summary: audit.summary,
    findings: audit.findings,
    files: audit.files,
    skills: discovery.skills ? { count: discovery.skills.skills.length, tokens: discovery.skills.tokens, dirs: discovery.skills.dirs } : undefined,
  }, null, 2);
}

export function toTerminalReport(discovery, audit, meta, opts = {}) {
  const color = opts.color !== false;
  const s = audit.summary;
  const out = [];
  out.push(`${colorize('context-budget', C.bold, color)} ${colorize(`v${meta.version}`, C.dim, color)} ${colorize(discovery.root, C.dim, color)}`);
  out.push('');

  const warnCount = s.counts.error + s.counts.warning;
  out.push(`${colorize('Always-on context:', C.bold, color)} ${s.filesAlways} file(s), ~${colorize(fmt(s.alwaysTokens) + ' tokens', C.cyan, color)} per turn ` +
    `(${colorize('≈' + percentOfWindow(s.alwaysTokens, 128000) + '% of a 128k window', C.dim, color)})`);

  const alwaysFiles = audit.files.filter((f) => f.always).sort((a, b) => b.tokens - a.tokens);
  const width = Math.max(...alwaysFiles.map((f) => f.rel.length), 12);
  for (const f of alwaysFiles) {
    out.push(`  ${f.rel.padEnd(width)}  ${String(fmt(f.tokens)).padStart(6)} tok  ${String(f.lines).padStart(5)} lines  ${colorize(`(${f.kind})`, C.dim, color)}`);
  }
  if (audit.files.some((f) => !f.always)) {
    const cond = audit.files.filter((f) => !f.always);
    out.push(`  ${colorize(`${cond.length} conditional file(s)`, C.dim, color)} (${colorize(`~${fmt(s.conditionalTokens)} tokens`, C.dim, color)} when matched, not counted above)`);
  }
  if (s.skillCount > 0) {
    out.push(`  ${colorize(`${s.skillCount} installed skill(s)`, C.dim, color)} (name + description only): ${colorize(`~${fmt(s.skillTokens)} tokens`, C.cyan, color)} per turn`);
    if (s.skillCount) s.totalTokens = s.alwaysTokens + s.skillTokens;
    out.push(`  ${colorize('Total fixed cost per turn:', C.bold, color)} ~${colorize(fmt(s.alwaysTokens + s.skillTokens) + ' tokens', C.cyan, color)}`);
  }
  out.push('');

  if (audit.findings.length === 0) {
    out.push(colorize('No findings. The always-on context is lean.', C.green, color));
    if (alwaysFiles.length === 0 && s.skillCount === 0) {
      out.push(colorize('No always-on instruction files or skills found here; try --global to include user-level files and installed skills.', C.dim, color));
    }
    return out.join('\n');
  }

  const label = (sev) => {
    if (sev === 'error') return colorize('ERROR', C.red, color);
    if (sev === 'warning') return colorize('WARN ', C.yellow, color);
    return colorize('INFO ', C.dim, color);
  };
  out.push(`${colorize('Findings:', C.bold, color)} ${s.counts.error} error, ${s.counts.warning} warning, ${s.counts.info} info`);
  for (const f of audit.findings) {
    out.push(`  ${label(f.severity)} ${colorize(f.ruleId, C.bold, color)} ${f.file}:${f.line}`);
    out.push(`         ${f.message}`);
    if (f.suggestion) out.push(`         ${colorize('fix: ' + f.suggestion, C.dim, color)}`);
  }
  out.push('');
  out.push(colorize(warnCount ? 'docs: https://github.com/Kjiwoo-enmikseu/context-budget#rules' : '', C.dim, color));
  return out.join('\n').trimEnd();
}

export function toMarkdownReport(discovery, audit, meta) {
  const s = audit.summary;
  const lines = [];
  lines.push(`# Context budget — ${discovery.root}`, '');
  lines.push(`**Always-on context:** ${s.filesAlways} file(s), **~${fmt(s.alwaysTokens)} tokens per turn** (≈${percentOfWindow(s.alwaysTokens, 128000)}% of a 128k window).`, '');
  lines.push('| File | Kind | Loaded | Tokens | Lines |', '|---|---|---|---:|---:|');
  for (const f of audit.files) {
    lines.push(`| \`${f.rel}\` | ${f.kind} | ${f.always ? 'every turn' : 'conditional'} | ${fmt(f.tokens)} | ${f.lines} |`);
  }
  if (s.skillCount) {
    lines.push('', `**Installed skills (name + description only):** ${s.skillCount} skills, ~${fmt(s.skillTokens)} tokens per turn. Total fixed cost: ~${fmt(s.alwaysTokens + s.skillTokens)} tokens per turn.`);
  }
  lines.push('', '## Findings', '');
  if (audit.findings.length === 0) lines.push('No findings.');
  for (const f of audit.findings) {
    lines.push(`- **${f.ruleId}** \`${f.file}:${f.line}\` — ${f.message}`);
    if (f.suggestion) lines.push(`  - _fix:_ ${f.suggestion}`);
  }
  return lines.join('\n');
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function toHtmlReport(discovery, audit, meta) {
  const s = audit.summary;
  const total = s.alwaysTokens + (s.skillCount ? s.skillTokens : 0);
  const rows = audit.files.map((f) => `
      <tr class="${f.always ? '' : 'cond'}">
        <td><code>${esc(f.rel)}</code></td>
        <td>${esc(f.kind)}</td>
        <td>${f.always ? 'every turn' : 'conditional'}</td>
        <td class="n">${fmt(f.tokens)}</td>
        <td class="n">${fmt(f.lines)}</td>
      </tr>`).join('');
  const findings = audit.findings.length === 0
    ? '<p class="none">No findings.</p>'
    : audit.findings.map((f) => `
      <div class="finding sev-${f.severity}">
        <div class="fhead"><span class="sev">${f.severity}</span> <b>${f.ruleId}</b> <code>${esc(f.file)}:${f.line}</code></div>
        <p>${esc(f.message)}</p>
        ${f.suggestion ? `<p class="fix">${esc(f.suggestion)}</p>` : ''}
      </div>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Context budget — ${esc(discovery.root)}</title>
<style>
  :root { --ink:#1a1a1a; --muted:#6a6a6a; --rule:#dcd7ce; --paper:#fbf9f4; --accent:#157f5f; --warn:#b3502a; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); line-height:1.6;
    font-family: ui-sans-serif, -apple-system, "Segoe UI", "PingFang SC", "Noto Sans CJK SC", sans-serif; }
  main { max-width:58rem; margin:0 auto; padding:3.5rem 1.5rem 5rem; }
  h1 { font-family: ui-serif, "Songti SC", Georgia, serif; font-weight:600; font-size:clamp(1.7rem,3.4vw,2.4rem); margin:0 0 .3rem; }
  .sub { color:var(--muted); font-size:.9rem; margin:0 0 2.4rem; }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(13rem,1fr)); gap:1rem 2rem; margin-bottom:2.6rem; }
  .card { border-top:1px solid var(--ink); padding-top:.7rem; }
  .card b { display:block; font-family:ui-monospace,Menlo,Consolas,monospace; font-size:1.9rem; font-weight:600; font-variant-numeric:tabular-nums; }
  .card span { color:var(--muted); font-size:.86rem; }
  h2 { font-family: ui-serif, "Songti SC", Georgia, serif; font-size:1.2rem; font-weight:600; margin:2.6rem 0 .9rem; }
  table { border-collapse:collapse; width:100%; font-size:.92rem; }
  th, td { text-align:left; padding:.5rem .6rem; border-bottom:1px solid var(--rule); }
  th { font-size:.74rem; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); border-bottom:1px solid var(--ink); }
  td.n, th.n { text-align:right; font-family:ui-monospace,Menlo,Consolas,monospace; font-variant-numeric:tabular-nums; }
  tr.cond { color:var(--muted); }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size:.86em; background:#f1ede4; padding:.08em .32em; border-radius:2px; }
  .finding { border-left:2px solid var(--rule); padding:.2rem 0 .2rem 1rem; margin:0 0 1.3rem; }
  .finding.sev-warning { border-left-color:var(--warn); }
  .finding.sev-error { border-left-color:#a5281b; }
  .fhead { font-size:.9rem; }
  .sev { font-size:.68rem; letter-spacing:.08em; text-transform:uppercase; color:var(--muted); }
  .finding p { margin:.35rem 0 0; }
  .fix { color:var(--muted); font-size:.88rem; }
  .none { color:var(--muted); }
  footer { margin-top:3rem; color:var(--muted); font-size:.84rem; }
</style>
</head>
<body>
<main>
  <h1>Context budget</h1>
  <p class="sub"><code>${esc(discovery.root)}</code> · context-budget v${esc(meta.version)} · estimated tokens</p>

  <div class="cards">
    <div class="card"><b>${fmt(total)}</b><span>fixed tokens every turn</span></div>
    <div class="card"><b>${fmt(s.alwaysTokens)}</b><span>from ${s.filesAlways} always-on file(s)</span></div>
    <div class="card"><b>${s.skillCount ? fmt(s.skillTokens) : '—'}</b><span>${s.skillCount ? `from ${s.skillCount} installed skill(s)` : 'skills not included'}</span></div>
    <div class="card"><b>${percentOfWindow(total, 128000)}%</b><span>of a 128k context window</span></div>
  </div>

  <h2>Files</h2>
  <table>
    <thead><tr><th>File</th><th>Kind</th><th>Loaded</th><th class="n">Tokens</th><th class="n">Lines</th></tr></thead>
    <tbody>${rows}
    </tbody>
  </table>

  <h2>Findings</h2>
  ${findings}

  <footer>Estimates are character-based; rules are heuristics. <a href="https://github.com/Kjiwoo-enmikseu/context-budget">context-budget</a></footer>
</main>
</body>
</html>
`;
}
