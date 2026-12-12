---
name: 1panel-bridge
description: Unofficial standalone 1Panel API bridge using live version-matched Swagger specs and explicit per-server .env files.
compatibility: Requires Node 20.11+. Zero external dependencies; standalone (does not require official 1panel-skills).
disable-model-invocation: true
---

# 1Panel Bridge

Every 1Panel operation runs through `node <this-skill>/scripts/1panel.mjs`. The CLI caches the live panel's version-matched `swagger.json` in `os.tmpdir()` and enforces `call` / `sudo` boundaries mechanically.

## Credentials

- Pass the user's server `.env` file path via `--env-file <path>` (for example, `@prod.env` -> `--env-file prod.env`) or via `ONEPANEL_ENV_FILE`. Let `1panel.mjs` read the file directly; keep `.env` contents, API keys, and signed headers out of output and logs.
- When none of `--env-file`, `ONEPANEL_ENV_FILE`, or `ONEPANEL_BASE_URL` + `ONEPANEL_API_KEY` is present, stop and ask the user which `.env` file to target. There is no global default `.env`.

## Workflow

Run these steps in order for every task:

1. **Sync once per session** to read the panel's `systemVersion`, warm the `os.tmpdir()` spec cache, and get the Tag directory:
   ```bash
   node <this-skill>/scripts/1panel.mjs docs sync --env-file <path>
   ```
   *Done when*: panel version and Tag directory are printed.
2. **Inspect the exact contract** from the cached spec before calling any API:
   ```bash
   node <this-skill>/scripts/1panel.mjs docs list --tag <Tag> --env-file <path>
   node <this-skill>/scripts/1panel.mjs docs search <keyword> --env-file <path>
   node <this-skill>/scripts/1panel.mjs docs show <METHOD> <PATH> --env-file <path>
   ```
   Source every path, required field, enum, and nested struct from `docs show` (pass `--version <v>` after `docs sync` to skip re-querying the panel version).
   *Done when*: exact method, path, body/form fields, and tier (`call` / `sudo`) are verified from `docs show`.
3. **Read live target state** via `call` before mutating:
   ```bash
   node <this-skill>/scripts/1panel.mjs call <METHOD> <PATH> [--body-json '<JSON>'] --env-file <path>
   ```
   *Done when*: target IDs, names, status, and node (if multi-node) are confirmed from live panel output.
4. **Execute by tier**:
   - **Regular `call`**: when user intent is clear and fields are verified from `docs show` + live state, execute `call` directly and report the endpoint and key result (use `--dry-run` whenever you want to inspect the resolved URL and payload first):
     ```bash
     node <this-skill>/scripts/1panel.mjs call <METHOD> <PATH> --body-json '<JSON>' --env-file <path>
     ```
     For `multipart/form-data` endpoints, pass repeatable `--form key=value` and `--form key=@<filePath>` instead of `--body-json`. Small files only (buffered in memory). For binary/file downloads, pass `--out <filePath>` to write raw bytes losslessly to disk.
   - **Cascade cleanup flags**: for any boolean field marked `**cascade**` by `docs show`, execute directly if the user's request already specifies how to handle those associated resources; otherwise ask one concise question covering those flags before deleting. Default `force` / `forceDelete` to `false` without asking.
   - **`sudo` security redline** (panel auth, login, password, MFA, passkey, security entrance, bind/port/SSL, and API key mutations): `call` refuses these mechanically. Explain the concrete impact and wait for explicit user confirmation before running `sudo`:
     ```bash
     node <this-skill>/scripts/1panel.mjs sudo <METHOD> <PATH> --body-json '<JSON>' --env-file <path>
     ```

## Offline & Multi-Node

- **Offline spec**: if GitHub is unreachable or the release tag is unavailable, pass `--spec-file <local-swagger.json>` on `docs` / `call` / `sudo`.
- **Multi-node**: resolve the target node ID via `call` first, then pass `--node <id>` (`--node=<id>` on Git Bash) to target `?operateNode=<id>`.
