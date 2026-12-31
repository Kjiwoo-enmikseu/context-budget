# context-budget

**你的编程 agent 在你开口之前，就已经先付了一笔钱。**
`AGENTS.md`、`CLAUDE.md`、`.cursorrules`、Copilot 指令，加上每个已安装技能的元信息，每一轮对话都会整段塞进上下文。这个命令行工具负责算出这笔固定开销，顺手找出「两个文件说重复的话」「两个文件互相矛盾」的地方，并告诉你先删哪部分。

零运行时依赖 · 默认完全离线 · Node ≥ 18.17 · MIT

**样例报告：** <https://kjiwoo-enmikseu.github.io/context-budget/sample-report.html>
**10 个公开仓库的实测：** <https://kjiwoo-enmikseu.github.io/context-budget/benchmark.html>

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

（上面这段是自带样例项目的输出，`npm run demo` 可以自己跑一遍。）

## 它会读哪些文件

| 文件 | 什么情况算「每轮必带」 |
|---|---|
| `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`.cursorrules`、`.windsurfrules`、`.clinerules` | 项目根目录存在就算 |
| `.github/copilot-instructions.md` | 存在就算 |
| `.cursor/rules/*.mdc` | frontmatter 写了 `alwaysApply: true`；按 `globs` 或只有 `description` 的算**条件加载** |
| `.windsurf/rules/*.md` | frontmatter 写了 `trigger: always_on` |
| `.github/instructions/*.instructions.md` | `applyTo: **`；范围更窄的算**条件加载** |
| 子目录里的 `AGENTS.md` / `CLAUDE.md` | **条件加载**——只有在该目录下工作时才会被读 |
| `~/.claude/CLAUDE.md`、`~/.codex/AGENTS.md`、`~/.gemini/GEMINI.md` | 加 `--global` 才读 |
| 本机已安装技能（只算 `name` + `description`） | 加 `--skills` 或 `--global` |

条件加载的文件会单独列出、单独汇总，**不计入标题里那个数字**——因为它们不是每一轮都付。

## 规则

| 规则 | 级别 | 抓什么 |
|---|---|---|
| `CT01` | warning | 同一句指令出现在两个必带文件里（最常见：`AGENTS.md` 被整段复制进 `CLAUDE.md`） |
| `CT02` | warning | 必带文本里同时让用两个包管理器（一个文件说 `pnpm`，另一个说 `npm`） |
| `CT03` | warning | 必带文本里点名的路径在项目里不存在 |
| `CT04` | warning | 单个必带文件 ≥ 1,500 tokens 或 ≥ 300 行 |
| `CT05` | info | 全大写命令词（MUST / NEVER / CRITICAL）≥ 15 处——强调到一定程度就没人信了 |
| `CT06` | info | 必带文件里 ≥ 40% 且 ≥ 400 tokens 是代码块 |

`CT03` 会主动忽略：非 shell 的代码块（目录树、python 示例）、通用占位文件名（`scripts/tool.sh`）、以及 `<模板>`/通配符写法——第一版在真实仓库上跑时，这些正是误报的主要来源。

## 10 个公开仓库的实测

每个仓库自带指令文件的固定开销（2026-12-31，提交号和复现命令在[基准页](https://kjiwoo-enmikseu.github.io/context-budget/benchmark.html)）：

| 仓库 | 每轮固定 token | 文件数 |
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

其中 `openai/openai-python`、`anthropics/claude-code`、`ollama/ollama` 做了完整克隆并把所有规则跑了一遍：三份都是 0 条告警。差距本身就是结论——同样的机制，一个仓库花 92 个 token，另一个花 7,145 个，而工具本身不会提示你。

## 参数

```text
context-budget [scan] [path] [options]

  --global          同时读取用户级指令文件和本机已安装技能
  --skills          只加技能元信息
  --format <fmt>    terminal（默认）| json | markdown | html
  -o, --output <f>  把报告写到文件
  --fail-on <lvl>   告警级别达到多少时退出码为 1：error（默认）| warning | none
  --no-color        关闭终端颜色
  -h, --help        帮助
  -V, --version     版本号
```

### 放进 CI

```yaml
- run: npx @kjiwoo-enmikseu/context-budget@latest . --fail-on warning
```

### 和 skill-tuner 的关系

技能装多了的问题（描述太长、互相抢触发、引用的文件不存在）是另一个工具管的：[skill-tuner](https://github.com/Kjiwoo-enmikseu/skill-tuner)。
`context-budget --global` 只把技能元信息的 token 数并进总额；具体哪儿写重了、哪儿断了，用 skill-tuner 看。

## 先把局限说清楚

- token 是按字符估算的，不是某个模型的精确分词，只适合横向比较。
- 规则是启发式的。`CT02` 可能漏掉用自然语言描述的冲突，也可能被迁移说明骗到——看到告警先读一眼再动手。
- 它只读文件。MCP 工具定义和服务端提示词看不到，因为那些东西不在磁盘上。
- 认识的客户端清单故意保持很小，依据的是公开文档；各家规范会变，用之前对照一下上表。

## 参与开发

`npm test` 用 Node 内置测试运行器；最有用的反馈是一个能复现问题的最小项目目录。

## 许可证

MIT
