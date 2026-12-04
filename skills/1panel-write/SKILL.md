---
name: 1panel-write
description: Perform 1Panel write operations (create, update, delete, start, stop, restart) on containers, websites, apps, cronjobs and related resources. Use when the user asks to modify or remove something managed by 1Panel and the official 1panel-skills read-only actions cannot do it.
compatibility: Requires Node 20.11+ and the official 1panel-skills skill installed alongside. No npm install needed.
---

# 1Panel write operations

Prerequisite: the official `1Panel-dev/1Panel-skills` skill. Its actions are read-only; each
mutation endpoint exists only as a `reservedMutations` entry (method, path, one-line note). This
skill drives those endpoints through the CLI's generic `request` passthrough.

Every command below goes through `scripts/1panel.mjs`, which loads the panel's credentials and
then execs that official CLI with your arguments untouched. Credentials come from the environment
you exported, else from `~/.agents/skills/1panel-skills/.env`:

```bash
export ONEPANEL_BASE_URL=https://panel.example.com
export ONEPANEL_API_KEY=<panel → Settings → API Interface>
```

Nothing else reads that file — not the official skill, not this one — so `1panel.mjs` is the way
in. If a call fails with `Missing ONEPANEL_API_KEY`, the file is absent or the variable name is
misspelled. Set `ONEPANEL_ENV_FILE` to use a different file; see `.env.example` for the format.
Do not read or print API key values; let the loader access the credential file.
Do not print signed headers when diagnosing credential issues.

## Nothing here is mechanically enforced

`request` is a raw signed passthrough: any method, any path, any body. Nothing in either skill
checks it, and no API-key scope is fine-grained enough to cover individual endpoints. The only
real fences are the human confirmation below and the user's own decision. Treat every rule here as
required behaviour with no safety net behind it.

## A write needs a version-matched spec

Bodies are not in the official skill. They come from the panel's own spec, and only for the
version the panel reports — a shape from any other version is a guess.

Before the first write of a session, and again after any panel upgrade:

1. Read the version the panel reports:
   `POST /api/v2/core/settings/search/base` → `dto.SettingBaseInfo.systemVersion`
2. Look it up in [references/versions.json](references/versions.json) — version → `shapes digest`,
   one line per release these files have ever been generated from — and compare that digest with the
   `shapes digest` in [references/mutations.md](references/mutations.md):
   - **same digest** → the shapes did not move between those releases. The shipped files are this
     panel's shapes and only their `panel version` label is stale. Go on.
   - **different digest** → they did move. Regenerate per step 3 and read the write's fields from
     the fresh file.
   - **version not in the registry** → same as different: unknown shapes, regenerate. That run adds
     the version to the registry, so the next session answers this without a download.

   `generator` in the index header versions the digest algorithm itself. A digest computed by a
   different generator number is not comparable — regenerate instead of comparing.
3. Regenerate, never over the shipped files: they are the maintainer's artifact, not something a
   live session rewrites.

   ```bash
   node <this-skill>/scripts/fetch.mjs <systemVersion> \
     --out=/tmp/mutations-<systemVersion>.md --no-registry
   ```

   `fetch.mjs` downloads that release tag's `core/cmd/server/docs/swagger.json` — the spec compiled
   into the panel binary — trying the tag both with and without a leading `v`, then runs
   `generate.mjs` on it. `--out` names the index; one file per module is written beside it. Read the
   module file for the resource you are writing and re-confirm its fields.

   `--no-registry` is for a live session, which should not dirty the checkout. A maintainer
   regenerating on purpose drops it and the registry grows by one line.

Writing is never allowed on unverified shapes. There is no fallback to memory and no fallback to
another version's table; regenerating is the whole recovery path.

## Outcomes, and what the user hears

| Outcome | What you say |
| --- | --- |
| versions equal | "Panel `<systemVersion>`, table `<tableVersion>` — same, shapes verified." One line, no ceremony. |
| differs, same digest | "Panel is `<systemVersion>`; the table is for `<tableVersion>`. Same shapes digest — it still applies." Then continue. |
| differs, different digest | "Panel is `<systemVersion>`, table was `<tableVersion>`. Regenerated: <name what actually changed>." Then show this write's fields as read from the new table and confirm them before running. |
| version unreadable | Stop there. "Could not read `systemVersion` (<the error>). Writes are paused until the panel answers this API key." |
| spec unfetchable | Stop there. "Panel is `<systemVersion>` but its spec is not reachable (<the error>). Writes are paused — give me that version's `swagger.json` and I will regenerate from it." |

The last two are the only refusals, and each one names the missing thing and what would unblock it.
Never soften either into a proceed, and never offer to run it "from memory" or from the older
table — that is exactly the failure this gate exists to prevent. Reads (`run`, `actions`, `modules`)
are never gated by any of this.

The live Swagger UI is **not** usable here: `init/router/router.go` wraps `/1panel/swagger/*` in
`SessionAuth()`, which wants a web session cookie — an API key does not satisfy it, and the route
is registered before the global API-key middleware so it never sees one. The tagged spec is the
same content, reachable without logging in — that is what `fetch.mjs` pulls, and no panel has to
be logged into for any of this. Shape drift between releases is real but small and additive: of the
six releases from v2.3.2 to v2.5.1 the shapes changed twice, adding two optional fields.

## Reading

Reads go through declared actions, never through `request`:

```bash
node <this-skill>/scripts/1panel.mjs run containers listContainers
node <this-skill>/scripts/1panel.mjs run websites searchWebsites --input-json '{"name":"example"}'
node <this-skill>/scripts/1panel.mjs run nodes listAllSimpleNodes
```

`... 1panel.mjs modules` lists modules; `... actions <module>` lists what is currently writable.

## Writing

```bash
node <this-skill>/scripts/1panel.mjs request <METHOD> <PATH> --body-json '<JSON>' [--node <nodeId>]
```

Take `<METHOD>` and `<PATH>` verbatim from a `reservedMutations` entry. If an operation is not
declared there it is out of scope — `prune`, `flush` and similar are absent by design, not "not yet
found". Do not hunt for a working path and do not reach for HTTP directly.

Before running a write:

1. **Read the target.** One `run` call gives the exact names/ids, the current state, and the node.
   It catches pointless mutations (restarting a stopped container, deleting a name that does not
   exist) and it is the only way to name the target accurately in step 3.
2. **Get the body from the version-matched spec, not from memory.** Then show the user the concrete
   body, with every field's provenance, and let them accept or correct it:

   ```
   POST /api/v2/containers/operate   (shape from references/mutations-containers.md @ <tableVersion>, version matched)
     names      = ["web"]       verified (containers/search returned this name)
     operation  = "restart"     verified (enum: up/start/stop/restart/kill/pause/unpause/remove)
     taskID     =               dropped  (optional, not needed)
   Unverified fields: none.
   Confirm: 1) run as drafted  2) change a field  3) abort
   ```

   Label each field `verified (source)`, `unverified`, or `dropped`. If a field is required and you
   cannot confirm it, say which one and stop. Watch for paths whose URL says one thing and whose
   body says another — the module file calls these out per endpoint.
3. **Decide the destructive flags out loud.** See below.
4. **For irreversible writes, state exactly what will be destroyed** — the resource list and the
   cascade — and wait for an explicit go-ahead.
5. **Report** endpoint, status code, and the key result. A `200` with a `"code"` field in the body
   is still a failure; read the body.

## Destructive flags must be chosen, not defaulted

Some endpoints carry booleans that destroy something else as a side effect — deleting a website
can take its app, database and backups with it. The `references/mutations-<module>.md` file for
that resource marks every such field **cascade** on the endpoint it belongs to; those generated
files are the current list, not a list written down here.

Never set one of them yourself and never omit one silently. For each, say what it destroys and let
the user decide. Omitting a flag is a decision too, and it is theirs. This is why a vague "this may
also remove related resources" is not acceptable: the API names the consequences, so the request
can name them too.

## Irreversible operations

Reversible (still confirm with the user; a mistake is recoverable): creation, updates, HTTPS config,
monitor settings, cronjob enable/disable, and the start / stop / restart / upgrade / kill / pause /
unpause operations.

Irreversible — deleting data, or running something whose side effects you have not reviewed:

| Endpoint | Why |
| --- | --- |
| `POST /api/v2/websites/del` | deletes the website, plus whatever its flags say |
| `POST /api/v2/websites/ssl/update` | SSL material is replaced, not versioned |
| `POST /api/v2/apps/installed/op` with `operate: "delete"` | app removal, plus its flags |
| `POST /api/v2/apps/installed/params/update` | rewrites an installed app's configuration |
| `POST /api/v2/cronjobs/handle` | runs the job's own logic once; whatever it does, is done |
| `POST /api/v2/core/logs/clean` | deletes logs (`logType`: `login` or `operation`) |
| `POST /api/v2/hosts/monitor/clean` | deletes historical monitor data; takes no body |
| any `remove` / `delete` operation | container removal, etc. |

`POST /api/v2/core/licenses/bind/free` (the `nodes` module's `changeBind`) is declared by
`reservedMutations` but does **not** exist in the open-source build's spec — no license paths do.
Treat it as unavailable: do not attempt it and do not guess a body.

## Node targeting

`--node <id>` is appended as the `operateNode` query parameter. Resolve the id to a name with
`run nodes listAllSimpleNodes` first and put that name in the confirmation: a mistyped id is
otherwise invisible, and on a multi-node panel it means writing to the wrong machine. On Git Bash
use `--node=<id>`, or MSYS will rewrite the value.

## Diagnostics

- `{"code":401,"message":"API 接口密钥错误"}` — the signature is `md5("1panel" + key + timestamp)`,
  so the likely causes are a wrong key, an IP whitelist, or clock skew.
- `Missing ONEPANEL_API_KEY or --api-key` — the credential never reached the process, which is a
  different failure from a rejected one: check the `.env` path above before touching the key itself.
  `--base-url` / `--api-key` on the command line override both the file and the environment.
- Upstream may wire these mutations into real actions with typed inputs eventually. When
  `actions <module>` stops returning them under `reservedMutations`, use the real action.

## Files

Two directories, split by what the model should do with them: `scripts/` is executed and never
needs reading, `references/` is read and never needs executing.

`scripts/`

- `1panel.mjs` — the command every example above runs: loads credentials, execs the official CLI,
  passes arguments and exit status through untouched. No logic of its own.
- `fetch.mjs` — `node fetch.mjs <version> [--out=<path>] [--no-registry]`. Downloads that tag's
  spec and regenerates. This is the whole maintenance story: when a panel version ships,
  `node scripts/fetch.mjs v<systemVersion>` once, commit the `mutations*.md` files and
  `versions.json`. A live
  session adds `--out=/tmp/... --no-registry` instead.
- `generate.mjs` — what `fetch.mjs` calls, also usable on a spec file you already have:
  `node generate.mjs <swagger.json> --version=<version> [--out=<path>]`. No dependencies; it reads
  field names, required flags and enums out of the spec and never from memory. Rarely changes.

`references/`

- `mutations.md` — the index: panel version, `shapes digest`, the conventions above, and which
  module file holds what. Read this first when the gate needs the digest.
- `mutations-<module>.md` — one file per module (`websites`, `cronjobs`, `containers`, `apps`,
  `monitoring`, `logs`, `nodes`): required fields, enums, destructive flags, and the nested
  structures that module's bodies use. Each carries the same digest as the index. Read only the
  module you are writing.
- `versions.json` — `<version>: <digest>` for every version these files have been generated from.
  One line per release; this is what lets step 2 answer without downloading anything.

All three scripts need Node 20.11+ and nothing else — no `npm install`.
