# Claude Code

在目标项目的 `.claude/settings.json` 中合并以下设置，保留其他键；已有明确的 `worktree.baseRef` 时保留并报告差异。

```json
{
  "worktree": {
    "baseRef": "head"
  }
}
```

执行 `implement-spec` 时，先在主工作区切到集成分支，再创建工单 worktree，并核对起点。该设置影响项目内所有 Claude Code 新建的 worktree。

保留默认并发。仅当用户指定上限时，将正整数转成字符串写入项目设置的 `env.CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`。

- 通过 `--add-dir` 或 `/add-dir` 挂载共享目录时，检查 `.claude/skills/setup-matt-pocock-skills/SKILL.md` 是否可读。缺少该入口时直接读取对应的 `.agents/skills` 源文件，并报告链接缺失。
- 按上游规则优先更新项目的 `CLAUDE.md`，其次为 `AGENTS.md`。两者都没有时询问用户，推荐跨客户端共用 `AGENTS.md`。
- 若 Claude Code 未加载已有的 `AGENTS.md`，本次显式读取并报告。不要为此复制项目指令或修改全局设置。
