---
name: setup-workspace
description: 初始化项目工作区。
disable-model-invocation: true
---

仅配置指定项目，默认当前主项目，无法确定时询问。

1. 找到已挂载的 `mattpocock/skills` 共享目录（含 `.agents/skills/setup-matt-pocock-skills/SKILL.md` 的根目录），显式运行本技能时按根目录 `AGENTS.md` 的同步步骤更新一次；本次已同步则跳过。
2. 按当前客户端读取 [Codex](references/codex.md) 或 [Claude Code](references/claude-code.md) 说明，仅合并指定设置。其他客户端跳过。
3. 在目标项目中读取并遵循共享目录下的 `.agents/skills/setup-matt-pocock-skills/SKILL.md`，保留上游确认步骤。未挂载时使用已安装的同名技能，找不到则询问路径。
4. 简述变更和未完成项。
