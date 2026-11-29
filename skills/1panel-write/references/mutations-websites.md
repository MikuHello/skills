# websites — 1Panel mutation shapes

> panel v2.5.1 · shapes digest `sha256:b7855a2b06a0b2c241446881730baf3f9d1a376ab6309983820e7ab2a7c8a4ca`
> Gate and other modules: [mutations.md](mutations.md) — read that before writing.

`*` required · `enum=[...]` only accepted values · **cascade** destroys something else
as a side effect and must be decided by the user, never defaulted.

## createWebsite

### `POST /api/v2/websites`

*Create website*

Body `request.WebsiteCreate`: 3 required of 33 fields.

| field | type | |
| --- | --- | --- |
| `IPV6` | `boolean` |  |
| `algorithm` | `string` |  |
| `alias` | `string` | **required** |
| `appID` | `integer` |  |
| `appInstall` | `request.NewAppInstall` |  |
| `appInstallID` | `integer` |  |
| `appType` | `string` | enum=`["new","installed"]` |
| `createDb` | `boolean` |  |
| `dbFormat` | `string` |  |
| `dbHost` | `string` |  |
| `dbName` | `string` |  |
| `dbPassword` | `string` |  |
| `dbUser` | `string` |  |
| `domains` | `array<request.WebsiteDomain>` |  |
| `enableSSL` | `boolean` |  |
| `ftpPassword` | `string` |  |
| `ftpUser` | `string` |  |
| `name` | `string` |  |
| `parentWebsiteID` | `integer` |  |
| `port` | `integer` |  |
| `proxy` | `string` |  |
| `proxyType` | `string` |  |
| `remark` | `string` |  |
| `runtimeID` | `integer` |  |
| `servers` | `array<dto.NginxUpstreamServer>` |  |
| `siteDir` | `string` |  |
| `streamPorts` | `string` |  |
| `taskID` | `string` |  |
| `templateOutputID` | `integer` |  |
| `type` | `string` | **required** |
| `udp` | `boolean` |  |
| `webSiteGroupID` | `integer` | **required** |
| `websiteSSLID` | `integer` |  |

## updateWebsite

### `POST /api/v2/websites/update`

*Update website*

Body `request.WebsiteUpdate`: 2 required of 7 fields.

| field | type | |
| --- | --- | --- |
| `IPV6` | `boolean` |  |
| `expireDate` | `string` |  |
| `favorite` | `boolean` |  |
| `id` | `integer` | **required** |
| `primaryDomain` | `string` | **required** |
| `remark` | `string` |  |
| `webSiteGroupID` | `integer` |  |

## operateWebsite

### `POST /api/v2/websites/operate`

*Operate website*

Body `request.WebsiteOp`: 1 required of 2 fields.

| field | type | |
| --- | --- | --- |
| `id` | `integer` | **required** |
| `operate` | `string` |  |

## deleteWebsite

### `POST /api/v2/websites/del`

*Delete website*

Body `request.WebsiteDelete`: 1 required of 5 fields.

| field | type | |
| --- | --- | --- |
| `deleteApp` | `boolean` | **cascade** |
| `deleteBackup` | `boolean` | **cascade** |
| `deleteDB` | `boolean` | **cascade** |
| `forceDelete` | `boolean` | **cascade** |
| `id` | `integer` | **required** |

## updateHttpsConfig

### `POST /api/v2/websites/:id/https`

*Update https conf*

Body `request.WebsiteHTTPSOp`: 1 required of 16 fields.

| field | type | |
| --- | --- | --- |
| `SSLProtocol` | `array<string>` |  |
| `algorithm` | `string` |  |
| `certificate` | `string` |  |
| `certificatePath` | `string` |  |
| `enable` | `boolean` |  |
| `hsts` | `boolean` |  |
| `hstsIncludeSubDomains` | `boolean` |  |
| `http3` | `boolean` |  |
| `httpConfig` | `string` | enum=`["HTTPSOnly","HTTPAlso","HTTPToHTTPS"]` |
| `httpsPorts` | `array<integer>` |  |
| `importType` | `string` |  |
| `privateKey` | `string` |  |
| `privateKeyPath` | `string` |  |
| `type` | `string` | enum=`["existed","auto","manual"]` |
| `websiteId` | `integer` | **required** |
| `websiteSSLId` | `integer` |  |

> The path uses `:id` but the body field is named `websiteId` —
> do not assume they match.

## updateCertificate

### `POST /api/v2/websites/ssl/update`

*Update ssl*

Body `request.WebsiteSSLUpdate`: 3 required of 20 fields.

| field | type | |
| --- | --- | --- |
| `acmeAccountId` | `integer` |  |
| `apply` | `boolean` |  |
| `autoRenew` | `boolean` |  |
| `description` | `string` |  |
| `dir` | `string` |  |
| `disableCNAME` | `boolean` |  |
| `dnsAccountId` | `integer` |  |
| `execShell` | `boolean` |  |
| `id` | `integer` | **required** |
| `keyType` | `string` |  |
| `nameserver1` | `string` |  |
| `nameserver2` | `string` |  |
| `nodes` | `string` |  |
| `otherDomains` | `string` |  |
| `primaryDomain` | `string` | **required** |
| `provider` | `string` | **required** |
| `pushDir` | `boolean` |  |
| `pushNode` | `boolean` |  |
| `shell` | `string` |  |
| `skipDNS` | `boolean` |  |

## Nested structures

Referenced by the bodies above, and by each other.

### dto.NginxUpstreamServer

`failTimeout`: `integer`, `failTimeoutUnit`: `string`, `flag`: `string`, `maxConns`: `integer`, `maxFails`: `integer`, `server`: `string`, `weight`: `integer`

### request.NewAppInstall

`advanced`: `boolean`, `allowPort`: `boolean`, `appDetailID`: `integer`, `containerName`: `string`, `cpuQuota`: `number`, `dockerCompose`: `string`, `editCompose`: `boolean`, `gpuConfig`: `boolean`, `hostMode`: `boolean`, `memoryLimit`: `number`, `memoryUnit`: `string`, `name`: `string`, `params`: `object`, `pullImage`: `boolean`, `restartPolicy`: `string` enum=["always","unless-stopped","no","on-failure"], `specifyIP`: `string`, `type`: `string`, `webUI`: `string`

### request.WebsiteDomain

`domain`*: `string`, `port`: `integer`, `ssl`: `boolean`
