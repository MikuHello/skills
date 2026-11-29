# logs — 1Panel mutation shapes

> panel v2.5.1 · shapes digest `sha256:b7855a2b06a0b2c241446881730baf3f9d1a376ab6309983820e7ab2a7c8a4ca`
> Gate and other modules: [mutations.md](mutations.md) — read that before writing.

`*` required · `enum=[...]` only accepted values · **cascade** destroys something else
as a side effect and must be decided by the user, never defaulted.

## cleanLogs

### `POST /api/v2/core/logs/clean`

*Clean operation logs*

Body `dto.CleanLog`: 1 required of 1 fields.

| field | type | |
| --- | --- | --- |
| `logType` | `string` | **required** enum=`["login","operation"]` |
