# cronjobs — 1Panel mutation shapes

> panel v2.5.1 · shapes digest `sha256:b7855a2b06a0b2c241446881730baf3f9d1a376ab6309983820e7ab2a7c8a4ca`
> Gate and other modules: [mutations.md](mutations.md) — read that before writing.

`*` required · `enum=[...]` only accepted values · **cascade** destroys something else
as a side effect and must be decided by the user, never defaulted.

## createCronjob

### `POST /api/v2/cronjobs`

*Create cronjob*

Body `dto.CronjobOperate`: 3 required of 35 fields.

| field | type | |
| --- | --- | --- |
| `alertCount` | `integer` |  |
| `alertMethod` | `string` |  |
| `alertTitle` | `string` |  |
| `appID` | `string` |  |
| `args` | `string` |  |
| `command` | `string` |  |
| `containerName` | `string` |  |
| `dbName` | `string` |  |
| `dbType` | `string` |  |
| `downloadAccountID` | `integer` |  |
| `exclusionRules` | `string` |  |
| `executor` | `string` |  |
| `groupID` | `integer` |  |
| `id` | `integer` |  |
| `ignoreErr` | `boolean` |  |
| `isDir` | `boolean` |  |
| `name` | `string` | **required** |
| `retainCopies` | `integer` |  |
| `retryTimes` | `integer` |  |
| `scopes` | `array<string>` |  |
| `script` | `string` |  |
| `scriptID` | `integer` |  |
| `scriptMode` | `string` |  |
| `secret` | `string` |  |
| `snapshotRule` | `dto.SnapshotRule` |  |
| `sourceAccountIDs` | `string` |  |
| `sourceDir` | `string` |  |
| `spec` | `string` | **required** |
| `specCustom` | `boolean` |  |
| `timeout` | `integer` |  |
| `type` | `string` | **required** |
| `urlItems` | `array<dto.CronjobURL>` |  |
| `url` | `string` |  |
| `user` | `string` |  |
| `website` | `string` |  |

## updateCronjob

### `POST /api/v2/cronjobs/update`

*Update cronjob*

Body `dto.CronjobOperate`: 3 required of 35 fields.

| field | type | |
| --- | --- | --- |
| `alertCount` | `integer` |  |
| `alertMethod` | `string` |  |
| `alertTitle` | `string` |  |
| `appID` | `string` |  |
| `args` | `string` |  |
| `command` | `string` |  |
| `containerName` | `string` |  |
| `dbName` | `string` |  |
| `dbType` | `string` |  |
| `downloadAccountID` | `integer` |  |
| `exclusionRules` | `string` |  |
| `executor` | `string` |  |
| `groupID` | `integer` |  |
| `id` | `integer` |  |
| `ignoreErr` | `boolean` |  |
| `isDir` | `boolean` |  |
| `name` | `string` | **required** |
| `retainCopies` | `integer` |  |
| `retryTimes` | `integer` |  |
| `scopes` | `array<string>` |  |
| `script` | `string` |  |
| `scriptID` | `integer` |  |
| `scriptMode` | `string` |  |
| `secret` | `string` |  |
| `snapshotRule` | `dto.SnapshotRule` |  |
| `sourceAccountIDs` | `string` |  |
| `sourceDir` | `string` |  |
| `spec` | `string` | **required** |
| `specCustom` | `boolean` |  |
| `timeout` | `integer` |  |
| `type` | `string` | **required** |
| `urlItems` | `array<dto.CronjobURL>` |  |
| `url` | `string` |  |
| `user` | `string` |  |
| `website` | `string` |  |

## updateCronjobStatus

### `POST /api/v2/cronjobs/status`

*Update cronjob status*

Body `dto.CronjobUpdateStatus`: 2 required of 2 fields.

| field | type | |
| --- | --- | --- |
| `id` | `integer` | **required** |
| `status` | `string` | **required** |

## handleCronjobOnce

### `POST /api/v2/cronjobs/handle`

*Handle cronjob once*

Body `dto.OperateByID`: 1 required of 1 fields.

| field | type | |
| --- | --- | --- |
| `id` | `integer` | **required** |

## Nested structures

Referenced by the bodies above, and by each other.

### dto.CronjobURL

`url`: `string`, `header`: `string`

### dto.SnapshotRule

`ignoreAppIDs`: `array<integer>`, `withImage`: `boolean`
