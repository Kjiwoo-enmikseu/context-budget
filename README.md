# context-budget

**Your coding agent pays for its instructions before you type anything.**
`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, Copilot instructions and the metadata of every installed
skill are injected on every turn. This CLI measures that fixed cost, finds instructions that are
duplicated across files or contradict each other, and points at what to cut.

Zero runtime dependencies · offline by default · Node >= 18.17 · MIT

**Live sample report:** <https://kjiwoo-enmikseu.github.io/context-budget/sample-report.html>
**Benchmark on 10 public repos:** <https://kjiwoo-enmikseu.github.io/context-budget/benchmark.html>

```bash
npx @kjiwoo-enmikseu/context-budget@latest .
```

```text
context-budget v0.1.0 /path/to/project

Always-on context: 3 file(s), ~769 tokens per turn (≈0.6% of a 128k window)
  AGENTS.md                   653 tok     89 lines  (agents)
  CLAUDE.md                    85 tok     11 lines  (claude)
  .cursor/rules/style.mdc      31 tok      6 lines  (cursor-rule)
  2 conditional file(s) (~56 tokens when matched, not counted above)

Findings: 0 error, 3 warning, 2 info
  INFO  CT01 CLAUDE.md:6
         2 line(s) (≈33 tokens) in CLAUDE.md also appear in AGENTS.md.
  WARN  CT02 AGENTS.md:1
         Always-on files invoke more than one package manager: pnpm (AGENTS.md); npm (CLAUDE.md).
  WARN  CT03 AGENTS.md:11
         `docs/bundle-budget.md` does not exist under the project root.
  INFO  CT05 AGENTS.md:1
         12 ALL-CAPS imperatives (MUST, NEVER, CRITICAL…) across 106 lines of always-on text.
```

(That is the bundled demo project; run `npm run demo` to see the same output yourself.)

## What it reads

| File | Counted as always-on when |
|---|---|
| `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules`, `.clinerules` | present at the project root |
| `.github/copilot-instructions.md` | present |
| `.cursor/rules/*.mdc` | frontmatter says `alwaysApply: true` (globs / description-only rules are **conditional**) |
| `.windsurf/rules/*.md` | frontmatter says `trigger: always_on` |
| `.github/instructions/*.instructions.md` | `applyTo: **` (anything narrower is **conditional**) |
| nested `AGENTS.md` / `CLAUDE.md` in subdirectories | **conditional** — only loaded when working under that directory |
| `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md` | with `--global` |
| installed skills (`name` + `description` only) | with `--skills` or `--global` |

Conditional files are listed and totalled separately — they are not part of the headline number,
because they are not paid on every turn.

## Rules

| Rule | Severity | What it catches |
|---|---|---|
| `CT01` | warning | The same instruction appears in two always-on files (typically `AGENTS.md` copied into `CLAUDE.md`) |
| `CT02` | warning | Two package managers invoked in always-on text (`pnpm` in one file, `npm` in another) |
| `CT03` | warning | A path named in always-on text does not exist in the project |
| `CT04` | warning | One always-on file is ≥ 1,500 tokens or ≥ 300 lines |
| `CT05` | info | ≥ 15 ALL-CAPS imperatives (`MUST`, `NEVER`, `CRITICAL`) — emphasis stops meaning anything |
| `CT06` | info | ≥ 40% of an always-on file (and ≥ 400 tokens) is fenced code |

`CT03` deliberately ignores fenced blocks that are not runnable shell, generic placeholder names
(`scripts/tool.sh`), and template/glob syntax — those were the dominant false positives when the
rule was first run on real repositories.

## Benchmark: 10 public repositories

Token cost of the instruction files each repository ships (2026-12-31; commit SHAs and the exact
commands are on the [benchmark page](https://kjiwoo-enmikseu.github.io/context-budget/benchmark.html)):

| Repository | Always-on tokens / turn | Files |
|---|---:|---:|
| vercel/next.js | 7,145 | 1 |
| langchain-ai/langchain | 4,407 | 1 |
| oven-sh/bun | 3,942 | 2 |
| supabase/supabase | 2,561 | 3 |
| cline/cline | 2,008 | 2 |
| sveltejs/svelte | 1,024 | 1 |
| openai/openai-python | 987 | 1 |
| astral-sh/uv | 893 | 1 |
| anthropics/claude-code | 461 | 1 |
| ollama/ollama | 92 | 2 |

Full audits (not just sizes) were run on `openai/openai-python`, `anthropics/claude-code` and
`ollama/ollama`: all three came back clean — 0 findings. The spread is the point: the same
mechanism costs 92 tokens in one repo and 7,145 in another, and there is no built-in hint about it.

## Options

```text
context-budget [scan] [path] [options]

  --global          also include user-level instruction files and installed skill metadata
  --skills          include installed skill metadata only
  --format <fmt>    terminal (default) | json | markdown | html
  -o, --output <f>  write the report to a file
  --fail-on <lvl>   exit 1 on findings at or above: error (default) | warning | none
  --no-color        disable ANSI colours
  -h, --help        show help
  -V, --version     print version
```

### In CI

```yaml
- run: npx @kjiwoo-enmikseu/context-budget@latest . --fail-on warning
```

### Skills

If you also want to audit the skills installed on your machine (description length, collisions,
orphan references), that is a separate tool: [skill-tuner](https://github.com/Kjiwoo-enmikseu/skill-tuner).
`context-budget --global` includes the skill metadata in the total; `skill-tuner` is what catches
overlapping descriptions and broken references.

## Limits, stated plainly

- Token counts are character-based estimates, not a model's tokenizer. Use them for comparison.
- Rules are heuristics. `CT02` can miss a conflict phrased in prose and can be fooled by migration
  notes — read the finding before acting on it.
- It only reads files. MCP tool schemas and server-side prompts are not counted, because they are
  not on disk in a form this tool can see.
- The list of recognised clients is deliberately small and based on public documentation; file
  conventions change, so check the table above against your client's docs.

## Contributing

`npm test` runs the suite with Node's built-in runner. Bug reports with a minimal project directory
are the most useful kind.

## License

MIT
