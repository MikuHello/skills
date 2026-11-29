# monitoring — 1Panel mutation shapes

> panel v2.5.1 · shapes digest `sha256:b7855a2b06a0b2c241446881730baf3f9d1a376ab6309983820e7ab2a7c8a4ca`
> Gate and other modules: [mutations.md](mutations.md) — read that before writing.

`*` required · `enum=[...]` only accepted values · **cascade** destroys something else
as a side effect and must be decided by the user, never defaulted.

## updateMonitorSetting

### `POST /api/v2/hosts/monitor/setting/update`

*Update monitor setting*

Body `dto.MonitorSettingUpdate`: 1 required of 2 fields.

| field | type | |
| --- | --- | --- |
| `key` | `string` | **required** enum=`["MonitorStatus","MonitorStoreDays","MonitorInterval","DefaultNetwork","DefaultIO"]` |
| `value` | `string` |  |

## cleanMonitorData

### `POST /api/v2/hosts/monitor/clean`

*Clean monitor data*

Body: **none**. Send the request without `--body-json`.
