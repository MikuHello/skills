# containers — 1Panel mutation shapes

> panel v2.5.1 · shapes digest `sha256:b7855a2b06a0b2c241446881730baf3f9d1a376ab6309983820e7ab2a7c8a4ca`
> Gate and other modules: [mutations.md](mutations.md) — read that before writing.

`*` required · `enum=[...]` only accepted values · **cascade** destroys something else
as a side effect and must be decided by the user, never defaulted.

## createContainer

### `POST /api/v2/containers`

*Create container*

Body `dto.ContainerOperate`: 2 required of 26 fields.

| field | type | |
| --- | --- | --- |
| `autoRemove` | `boolean` |  |
| `cmd` | `array<string>` |  |
| `cpuShares` | `integer` |  |
| `dns` | `array<string>` |  |
| `domainName` | `string` |  |
| `entrypoint` | `array<string>` |  |
| `env` | `array<string>` |  |
| `exposedPorts` | `array<dto.PortHelper>` |  |
| `extraHosts` | `array<dto.ExtraHost>` |  |
| `forcePull` | `boolean` |  |
| `hostname` | `string` |  |
| `image` | `string` | **required** |
| `labels` | `array<string>` |  |
| `memory` | `number` |  |
| `name` | `string` | **required** |
| `nanoCPUs` | `number` |  |
| `networks` | `array<dto.ContainerNetwork>` |  |
| `openStdin` | `boolean` |  |
| `privileged` | `boolean` |  |
| `publishAllPorts` | `boolean` |  |
| `restartPolicy` | `string` |  |
| `taskID` | `string` |  |
| `tty` | `boolean` |  |
| `user` | `string` |  |
| `volumes` | `array<dto.VolumeHelper>` |  |
| `workingDir` | `string` |  |

## updateContainer

### `POST /api/v2/containers/update`

*Update container*

Body `dto.ContainerOperate`: 2 required of 26 fields.

| field | type | |
| --- | --- | --- |
| `autoRemove` | `boolean` |  |
| `cmd` | `array<string>` |  |
| `cpuShares` | `integer` |  |
| `dns` | `array<string>` |  |
| `domainName` | `string` |  |
| `entrypoint` | `array<string>` |  |
| `env` | `array<string>` |  |
| `exposedPorts` | `array<dto.PortHelper>` |  |
| `extraHosts` | `array<dto.ExtraHost>` |  |
| `forcePull` | `boolean` |  |
| `hostname` | `string` |  |
| `image` | `string` | **required** |
| `labels` | `array<string>` |  |
| `memory` | `number` |  |
| `name` | `string` | **required** |
| `nanoCPUs` | `number` |  |
| `networks` | `array<dto.ContainerNetwork>` |  |
| `openStdin` | `boolean` |  |
| `privileged` | `boolean` |  |
| `publishAllPorts` | `boolean` |  |
| `restartPolicy` | `string` |  |
| `taskID` | `string` |  |
| `tty` | `boolean` |  |
| `user` | `string` |  |
| `volumes` | `array<dto.VolumeHelper>` |  |
| `workingDir` | `string` |  |

## operateContainer

### `POST /api/v2/containers/operate`

*Operate Container*

Body `dto.ContainerOperation`: 2 required of 3 fields.

| field | type | |
| --- | --- | --- |
| `names` | `array<string>` | **required** |
| `operation` | `string` | **required** enum=`["up","start","stop","restart","kill","pause","unpause","remove"]` |
| `taskID` | `string` |  |

## Nested structures

Referenced by the bodies above, and by each other.

### dto.ContainerNetwork

`aliases`: `array<string>`, `driverOpts`: `object`, `gwPriority`: `integer`, `ipv4`: `string`, `ipv6`: `string`, `linkLocalIPs`: `array<string>`, `links`: `array<string>`, `macAddr`: `string`, `network`: `string`

### dto.ExtraHost

`hostname`: `string`, `ip`: `string`

### dto.PortHelper

`containerPort`: `string`, `hostIP`: `string`, `hostPort`: `string`, `protocol`: `string`

### dto.VolumeHelper

`containerDir`: `string`, `mode`: `string`, `shared`: `string`, `sourceDir`: `string`, `type`: `string`
