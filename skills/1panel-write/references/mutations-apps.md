# apps — 1Panel mutation shapes

> panel v2.5.1 · shapes digest `sha256:b7855a2b06a0b2c241446881730baf3f9d1a376ab6309983820e7ab2a7c8a4ca`
> Gate and other modules: [mutations.md](mutations.md) — read that before writing.

`*` required · `enum=[...]` only accepted values · **cascade** destroys something else
as a side effect and must be decided by the user, never defaulted.

## installApp

### `POST /api/v2/apps/install`

*Install app*

Body `request.AppInstallCreate`: 2 required of 24 fields.

| field | type | |
| --- | --- | --- |
| `advanced` | `boolean` |  |
| `allowPort` | `boolean` |  |
| `appDetailId` | `integer` | **required** |
| `appKey` | `string` |  |
| `containerName` | `string` |  |
| `cpuQuota` | `number` |  |
| `dockerCompose` | `string` |  |
| `editCompose` | `boolean` |  |
| `gpuConfig` | `boolean` |  |
| `hostMode` | `boolean` |  |
| `memoryLimit` | `number` |  |
| `memoryUnit` | `string` |  |
| `name` | `string` | **required** |
| `nodes` | `array<string>` |  |
| `params` | `object` |  |
| `pullImage` | `boolean` |  |
| `pushNode` | `boolean` |  |
| `restartPolicy` | `string` | enum=`["always","unless-stopped","no","on-failure"]` |
| `services` | `object` |  |
| `specifyIP` | `string` |  |
| `taskID` | `string` |  |
| `type` | `string` |  |
| `version` | `string` |  |
| `webUI` | `string` |  |

## operateInstalledApp

### `POST /api/v2/apps/installed/op`

*Operate installed app*

Body `request.AppInstalledOperate`: 2 required of 14 fields.

| field | type | |
| --- | --- | --- |
| `backup` | `boolean` |  |
| `backupId` | `integer` |  |
| `deleteBackup` | `boolean` | **cascade** |
| `deleteDB` | `boolean` | **cascade** |
| `deleteImage` | `boolean` | **cascade** |
| `detailId` | `integer` |  |
| `dockerCompose` | `string` |  |
| `favorite` | `boolean` |  |
| `forceDelete` | `boolean` | **cascade** |
| `installId` | `integer` | **required** |
| `operate` | `string` | **required** |
| `pullImage` | `boolean` |  |
| `taskID` | `string` |  |
| `feishuTransition` | `dto.AgentFeishuTransition` |  |

## updateAppInstallParams

### `POST /api/v2/apps/installed/params/update`

*Change app params*

Body `request.AppInstalledUpdate`: 2 required of 17 fields.

| field | type | |
| --- | --- | --- |
| `advanced` | `boolean` |  |
| `allowPort` | `boolean` |  |
| `containerName` | `string` |  |
| `cpuQuota` | `number` |  |
| `dockerCompose` | `string` |  |
| `editCompose` | `boolean` |  |
| `gpuConfig` | `boolean` |  |
| `hostMode` | `boolean` |  |
| `installId` | `integer` | **required** |
| `memoryLimit` | `number` |  |
| `memoryUnit` | `string` |  |
| `params` | `object` | **required** |
| `pullImage` | `boolean` |  |
| `restartPolicy` | `string` | enum=`["always","unless-stopped","no","on-failure"]` |
| `specifyIP` | `string` |  |
| `type` | `string` |  |
| `webUI` | `string` |  |

## Nested structures

Referenced by the bodies above, and by each other.

### dto.AgentFeishuTransition

`confirmed`: `boolean`, `streaming`: `boolean`, `groupSessionScope`: `string` enum=["group","group_sender","group_topic","group_topic_sender"], `requireMention`: `string` enum=["true","false"]
