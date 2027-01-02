import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverContext } from './discover.js';
import { runAudit } from './audit.js';
import { toJsonReport, toTerminalReport, toMarkdownReport, toHtmlReport } from './report.js';
import { estimateTokens } from './tokens.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

const HELP = `context-budget v${PKG.version} — what your coding agent pays before you type anything

USAGE
  context-budget [scan] [path] [options]

WHAT IT READS (always-on by default)
  AGENTS.md, CLAUDE.md, GEMINI.md      project root, plus ~/.claude/CLAUDE.md, ~/.codex/AGENTS.md
  .cursorrules, .windsurfrules, .clinerules
  .cursor/rules/*.mdc                  alwaysApply: true counts; globs / description-only are conditional
  .github/copilot-instructions.md      and .github/instructions/*.md (applyTo: ** counts)
  .windsurf/rules/*.md                 trigger: always_on counts
  nested AGENTS.md / CLAUDE.md         reported as conditional (only loaded under that directory)

OPTIONS
  --global           also include user-level instruction files and installed skill metadata
  --skills           include installed skill metadata (name + description) only
  -f, --format <fmt> terminal (default) | json | markdown | html
  -o, --output <f>   write the report to a file
  --fail-on <lvl>    exit 1 on findings at or above: error (default) | warning | none
  --no-color         disable ANSI colors
  -h, --help         show this help
  -V, --version      print version

EXAMPLES
  npx context-budget .                       # audit the current project
  npx context-budget . --global             # + your user-level files and installed skills
  npx context-budget . --format html -o context-budget.html
  npx context-budget . --fail-on warning    # CI gate
`;

export function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = { path: '.', format: 'terminal', output: null, failOn: 'error', color: true, global: false, skills: false, help: false, version: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') { opts.help = true; continue; }
    if (a === '-V' || a === '--version') { opts.version = true; continue; }
    if (a === '--global') { opts.global = true; continue; }
    if (a === '--skills') { opts.skills = true; continue; }
    if (a === '--no-color') { opts.color = false; continue; }
    if (a === '-f' || a === '--format' || a === '-o' || a === '--output' || a === '--fail-on') {
      const value = args[++i];
      if (value === undefined) throw new Error(`Missing value for ${a}`);
      if (a === '-f' || a === '--format') opts.format = value;
      else if (a === '-o' || a === '--output') opts.output = value;
      else opts.failOn = value;
      continue;
    }
    if (a.startsWith('-')) { throw new Error(`Unknown option: ${a}`); }
    if (a === 'scan') continue;
    opts.path = a;
  }
  return opts;
}

export function main(argv = process.argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  if (opts.help) { console.log(HELP); return 0; }
  if (opts.version) { console.log(PKG.version); return 0; }

  if (!['terminal', 'json', 'markdown', 'html'].includes(opts.format)) {
    console.error(`Unknown format: ${opts.format} (use terminal | json | markdown | html)`);
    return 2;
  }
  if (!['error', 'warning', 'none'].includes(opts.failOn)) {
    console.error(`Unknown --fail-on level: ${opts.failOn}. Use error, warning or none.`);
    return 2;
  }

  const root = path.resolve(opts.path);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    console.error(`Not a directory: ${opts.path}`);
    return 2;
  }

  const discovery = discoverContext(root, { global: opts.global, skills: opts.skills || opts.global });
  // If the scanned directory is itself a directory of skills (no instruction files found but SKILL.md inside), say so.
  const audit = runAudit(discovery);
  const meta = { version: PKG.version };

  let out;
  if (opts.format === 'json') out = toJsonReport(discovery, audit, meta);
  else if (opts.format === 'markdown') out = toMarkdownReport(discovery, audit, meta);
  else if (opts.format === 'html') out = toHtmlReport(discovery, audit, meta);
  else out = toTerminalReport(discovery, audit, meta, { color: opts.color && process.stdout.isTTY });

  if (opts.output) {
    fs.writeFileSync(opts.output, out, 'utf8');
    console.error(`Wrote ${opts.output} (${audit.summary.filesAlways} always-on file(s), ~${audit.summary.alwaysTokens} tokens/turn, ${audit.findings.length} finding(s))`);
  } else {
    console.log(out);
  }

  const rank = { error: 3, warning: 2, info: 1 };
  const threshold = opts.failOn === 'none' ? Infinity : rank[opts.failOn];
  const worst = audit.findings.reduce((max, f) => Math.max(max, rank[f.severity] || 0), 0);
  return worst >= threshold ? 1 : 0;
}
