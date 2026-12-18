# Codex

在目标项目的 `.codex/config.toml` 中合并以下设置，用户指定的并发数优先。

```toml
[agents]
max_concurrent_threads_per_session = 12
```

已有 `[agents]` 时复用该表；已有旧键 `max_threads` 时用新键替换。值相同且无旧键时跳过。
