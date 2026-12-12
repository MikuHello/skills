# 1panel-bridge

Unofficial, standalone 1Panel v2 API bridge skill for AI coding agents. Reads and mutates any 1Panel instance through live version-matched Swagger specs and explicit per-server `.env` files — with zero npm dependencies.

## Why This Exists (Positioning)

The official [`1Panel-dev/1Panel-skills`](https://github.com/1Panel-dev/1Panel-skills) skill provides curated read-only actions, which is great for safe inspection, but leaves two gaps when operating real panels:

1. **Read/write scope gap**: mutations (and many newer v2 endpoints) are absent or left as unverified stubs.
2. **Version lag**: statically generated endpoint tables drift behind fast 1Panel releases and bloat the skill directory.

`1panel-bridge` is deliberately **standalone and unofficial**. It does not depend on `1panel-skills`, ships no pre-generated endpoint tables, and instead queries each panel's live `systemVersion` and pulls that exact release's `core/cmd/server/docs/swagger.json` on demand.

## Architecture

- **Zero external dependencies**: Node.js `20.11+` built-ins only (`node:crypto`, `node:fs`, `node:https`, `node:os`, `node:path`, `node:util`, `fetch`). No `npm install`, no `node_modules`.
- **Clean skill directory (`os.tmpdir()` spec cache)**: downloaded specs are written atomically to `os.tmpdir()/1panel-spec-<version>.json`. The skill folder stays untouched, so `npx skills update` never encounters dirty checkouts.
- **Compact Tag directory (~237 tokens)**: `docs sync` prints a single compact map (e.g. `AI(102), File(59), Website(59), ...`) covering all 800+ endpoints so the agent navigates straight to the right module instead of guessing paths.
- **Mechanical tier guards**: every `call` and `sudo` invocation validates `(METHOD, PATH)` against the version-matched spec (supporting concrete `:param` / `{param}` paths and preserving query strings) and enforces the `sudo` security-redline boundary before sending HTTP.

```text
skills/1panel-bridge/
├── SKILL.md            # Concise agent workflow instructions (user-invoked)
├── README.md           # Human documentation (this file)
├── .env.example        # Per-server credential template
└── scripts/
    ├── 1panel.mjs      # Single CLI entrypoint (docs / call / sudo)
    └── lib/
        ├── client.mjs  # Isolated .env loader, MD5 signer, JSON/multipart HTTP/HTTPS client
        ├── spec.mjs    # os.tmpdir() spec cache & docs formatters
        └── policy.mjs  # Security-redline tiering, param matching, cascade detection
```

## Multi-Server `.env` Setup

Create one `.env` file per 1Panel instance using [`.env.example`](.env.example) (keep these files outside version control):

```env
ONEPANEL_BASE_URL=https://panel.example.com
ONEPANEL_API_KEY=<YOUR_API_KEY>

# Optional
# ONEPANEL_TIMEOUT_MS=30000
# ONEPANEL_SKIP_TLS_VERIFY=true
```

Pass the server file explicitly with `--env-file`:

```bash
node scripts/1panel.mjs docs sync --env-file ./prod.env
node scripts/1panel.mjs call POST /containers/search --body-json '{"page":1,"pageSize":20}' --env-file ./staging.env
```

### Credential Precedence & Isolation

Exactly one configuration source is selected per invocation (no per-key fallthrough across sources):

1. Explicit `--env-file <path>` — all panel settings (`ONEPANEL_BASE_URL`, `ONEPANEL_API_KEY`, `ONEPANEL_TIMEOUT_MS`, `ONEPANEL_SKIP_TLS_VERIFY`) are loaded strictly from this file.
2. `ONEPANEL_ENV_FILE` — all panel settings are loaded strictly from that file.
3. Process environment (`ONEPANEL_BASE_URL`, `ONEPANEL_API_KEY`, `ONEPANEL_TIMEOUT_MS`, `ONEPANEL_SKIP_TLS_VERIFY`) — used only when neither `--env-file` nor `ONEPANEL_ENV_FILE` is set.

There is **no silent global fallback** (such as `~/.agents/skills/1panel-skills/.env`), credentials cannot be passed on the command line, and the configured API key and `1Panel-Token` headers are redacted from text output, errors, and `--dry-run` previews (raw binary downloads via `--out` or binary stdout emit unmodified response bytes).

## CLI Reference

```bash
node scripts/1panel.mjs <command> [args] [options]
```

### Documentation Commands (`docs`)

| Command | Purpose |
| --- | --- |
| `docs sync [--env-file <p>] [--version <v>] [--spec-file <p>]` | Detect panel version, warm `os.tmpdir()` spec cache, and print compact Tag directory |
| `docs list --tag <Tag>` | List all endpoints under `<Tag>` (marking `[sudo]` security-redline endpoints and `[xpack]` paths) |
| `docs search <keyword> [--limit <n>]` | Case-insensitive substring search across path, summary, and tags (default limit: 25) |
| `docs show <METHOD> <PATH>` | Display request fields, required flags, enums, `**cascade**` flags, `:id` mismatch warnings, and referenced definitions from the panel's Swagger spec |

### Execution Commands (`call` / `sudo`)

| Command | Mechanical Guard |
| --- | --- |
| `call <METHOD> <PATH>` | Verifies endpoint exists in spec; **blocks `sudo` security-redline endpoints** and unsubstituted path templates |
| `sudo <METHOD> <PATH>` | Verifies endpoint exists in spec and is classified `sudo`; intended for confirmed security-redline operations |

### Common Options

| Option | Description |
| --- | --- |
| `--env-file <path>` | Load all server settings strictly from an explicit `.env` file |
| `--version <v>` | Target panel version (e.g. `v2.6.0`), skipping the live version query |
| `--spec-file <path>` | Use a local `swagger.json` file (offline mode) |
| `--node <id>` | Append `?operateNode=<id>` for multi-node panels (use `--node=<id>` on Git Bash) |
| `--body-json '<JSON>'` | JSON request payload (validated before sending; cannot combine with `--form`) |
| `--form <key=val\|@file>` | Repeatable `multipart/form-data` field (`key=value` for text, `key=@<path>` for file upload). Small files only (buffered in memory). |
| `--out <filePath>` | Write raw response bytes verbatim to a file (atomic write; lossless for binary downloads) |
| `--dry-run` | Preview resolved URL, tier, payload/form metadata, and `cascadeFields` without sending HTTP (zero network calls when `--spec-file` or a cached `--version` is provided) |

## Security Redline (`sudo`) & Harness Prefix Approvals

`1panel-bridge` uses a narrow, explicit **B-tier security redline** covering endpoints that can rotate credentials or lock out panel access (20 endpoints verified in 1Panel `v2.6.0`):

- **All non-GET endpoints under `/core/auth/*`**:
  - API key management: `/core/auth/api/generate`, `/core/auth/api/update`
  - Account & password: `/core/auth/current/update`, `/core/auth/expired/reset`, `/core/auth/login`, `/core/auth/logout`
  - MFA & Passkeys: `/core/auth/mfa`, `/core/auth/mfa/bind`, `/core/auth/mfa/close`, `/core/auth/mfalogin`, `/core/auth/passkey/*`
- **Security-sensitive non-GET endpoints under `/core/settings/*`**:
  - `/core/settings/update` (security entrance, IP whitelist, session timeout, credentials)
  - `/core/settings/password/update` (dedicated password route where present)
  - `/core/settings/port/update` (panel listening port)
  - `/core/settings/bind/update` (bind address / IPv6)
  - `/core/settings/ssl/update`, `/core/settings/ssl/reload` (panel HTTPS certificate & reload)
  - `/core/settings/mfa*`, `/core/settings/interface*`, `/core/settings/entrance*`, `/core/settings/api*`

All `GET` / `HEAD` endpoints (including `GET /core/auth/*` and `GET /core/settings/*`) and all other non-redline panel endpoints (`POST /core/settings/search`, `POST /core/settings/memo`, `/websites/*`, `/containers/*`, etc.) use `call`.

### Pairing with Agent Harness Prefix Approvals

Because the subcommand sits right after the script path, you can configure granular command-prefix approvals in your coding agent harness:

- **Auto-approve**: `node .../1panel.mjs docs` (read-only spec lookup; by default sends a signed version-query `POST` to the panel and downloads/caches `swagger.json` from GitHub in `os.tmpdir()` on cache miss unless `--spec-file` or a cached `--version` is passed)
- **Review or session-approve**: `node .../1panel.mjs call` (regular panel queries and mutations; permission-review models can inspect the exact method, path, and payload while B-tier `sudo` redlines remain mechanically blocked)
- **Always prompt**: `node .../1panel.mjs sudo` (panel auth, passwords, MFA, port/bind/SSL, API keys)
