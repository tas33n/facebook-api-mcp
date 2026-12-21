# Setup

## Install

Use Node.js 24 and npm (library minimum: 20.18.1).

Install from npm after publication:

```sh
npm install facebook-api-mcp
# Release candidates:
npm install facebook-api-mcp@next
```

Or install directly from GitHub, including before the first npm release:

```sh
npm install github:tas33n/facebook-api-mcp
```

Pin a Git tag/full commit with `github:tas33n/facebook-api-mcp#<tag-or-commit>`
for a reproducible deployment. Both options install the `facebook-api-mcp` import.

Windows environment setup:

```powershell
$env:FACEBOOK_APP_STATE_PATH = 'D:\private\facebook-appstate.json'
node bot.cjs
```

Linux/macOS:

```sh
export FACEBOOK_APP_STATE_PATH=/private/facebook-appstate.json
node bot.cjs
```

Commit the application lockfile after installation. The distributed package
excludes development tests, private state and research artifacts.

## Account state

Supply an existing authenticated Facebook cookie array exported by a tool you
trust. Records contain `key`, `value`, `domain`, `path` and available security/
expiry attributes. Keep this credential file outside source/vendor directories.

```js
const login = require("facebook-api-mcp");
const api = await login({ appStatePath: process.env.FACEBOOK_APP_STATE_PATH }, {
  listenEvents: true, autoMarkRead: false, autoMarkDelivery: false,
  online: false, cookieRefreshIntervalMs: 1800000
});
```

`appStatePath` loads and atomically saves server-issued rotations. `sessionSavePath`
optionally adds another destination. `getAppState()` returns a cookie snapshot;
`saveSession()` flushes configured files. Do not run independent sessions writing
the same checkpoint. A host owning persistence can pass `{ appState: cookies }`
and `cookieRefreshIntervalMs: 0`, then checkpoint snapshots itself.
Credential login remains an advanced, deployment-sensitive native adapter.

## Token login

Token login accepts an eligible Facebook user access token (the plain `EAA...`
value) instead of requiring an existing cookie file. The provider exchanges it
against `https://b-graph.facebook.com/auth/create_session_for_app` for
server-issued session cookies, then verifies the web bootstrap and account
identity before login succeeds. Facebook decides whether a token is eligible;
the provider never mints cookies locally.

```js
const login = require("facebook-api-mcp");
const api = await login({
  accessToken: process.env.FACEBOOK_ACCESS_TOKEN,
  deviceId: process.env.FACEBOOK_TOKEN_DEVICE_ID,      // optional
  machineId: process.env.FACEBOOK_TOKEN_MACHINE_ID,    // optional context
  userID: process.env.FACEBOOK_TOKEN_USER_ID,          // optional expected uid
  appStatePath: process.env.FACEBOOK_APP_STATE_PATH    // optional checkpoint
}, { cookieRefreshIntervalMs: 1_800_000 });
```

`accessToken` also accepts the aliases `authToken`, `authenticationToken`,
`auth_token` and `access_token`. The exchange requires `c_user` and `xs`
cookies, rejects `i_user` or another account, and rejects a redirect to login or
checkpoint pages. A cookie checkpoint is not read at startup in token mode; when
`appStatePath` is configured it stores cookies issued by the exchange and later
rotations. Host-owned persistence can pass `appStatePath` or use
`saveSession()`/`getAppState()` snapshots as with cookie login.

Renewal uses the same exchange. `refreshSession()` (or the maintenance interval
when `cookieRefreshIntervalMs` is positive) re-exchanges the token when `c_user`
or `xs` is missing or within five minutes of expiry, or after Facebook rejects
the session. Refreshed cookies are validated in a temporary jar and must belong
to the same account before replacing the live jar; failed renewal leaves the
current session untouched. A successful renewal resets the `fb_dtsg` state and
checkpoints rotated cookies. Set `cookieRefreshIntervalMs: 0` when the host
schedules renewal itself and still call `refreshSession()` on demand.

The token itself is never logged. Terminal failures stop automatic retries for
that login object and are surfaced with a `code`:

| Code | Meaning / action |
| --- | --- |
| `TOKEN_INVALID` | Token rejected or expired; reauthenticate and supply a new token |
| `TOKEN_EXCHANGE_REJECTED` | Facebook refused the exchange for this app/token; do not retry unchanged |
| `TOKEN_COOKIES_MISSING` | Exchange returned no usable `c_user`/`xs` cookies |
| `TOKEN_ACCOUNT_MISMATCH` | Cookies belong to a different account or `userId` expectation |
| `AUTH_CHECKPOINT_REQUIRED` | Interactive verification needed before a token can be used |
| `TOKEN_WEB_SESSION_INVALID` | Exchanged cookies did not establish a valid web session |
| `TOKEN_EXCHANGE_UNAVAILABLE` | Temporary network/rate-limit/server failure; retried with backoff (about 60s) |

Hosts that receive Facebook's base64 credentials blob (starting `AQAAAA...`)
should extract its embedded `access_token`, `machine_id` and `uid` and pass the
plain token as `accessToken` (with optional `machineId`/`userID`). Do not pass
the whole blob as `accessToken`. Never commit tokens, cookie files or blobs to
source control; prefer environment variables or private host configuration files.

## Listener and shutdown

`listenMqtt(callback)` returns a handle, not a Promise or stop function. With
`emitReady: true`, wait for `{ type: "ready" }` before MQTT-only operations.
No general native E2EE implementation is included.

```js
const listener = api.listenMqtt((error, event) => {
  if (error) return console.error(error.code || "LISTENER_FAILED");
  // Route event to your bot's handlers.
});
// On shutdown:
await listener.stopListeningAsync();
await require("facebook-api-mcp/lib/mcp").disposeApi(api);
```

`disposeApi` stops listeners, saves state and disposes maintenance. `logout()` is
a remote account logout, not ordinary process shutdown.

## Configuration

Prefer login options such as `requestTimeoutMs`, `mqttResponseTimeoutMs`,
`autoReconnect`, `emitReady`, `listenEvents`, `selfListen`, `autoMarkRead`,
`autoMarkDelivery`, `cookieRefreshIntervalMs` and `actionLedgerPath`.
See `index.d.ts` and specialized guides for complete option shapes.

Environment overrides: `FACEBOOK_DEVICE_FILE`, `FACEBOOK_DEVICE_ID`,
`FACEBOOK_REGION`, `FACEBOOK_PROXY`, `FACEBOOK_USER_AGENT`,
`FACEBOOK_VERBOSE_MQTT`, `FACEBOOK_MQTT_BACKOFF_BASE`,
`FACEBOOK_MQTT_BACKOFF_MAX`, `FACEBOOK_MQTT_BACKOFF_FACTOR`,
`FACEBOOK_DISABLE_PREFLIGHT`. Device storage defaults to
`config/facebook-device.json` beneath the host working directory. Preserve an
existing device identity during migration.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| `SESSION_EXPIRED` | Sign in normally and refresh the designated cookie file |
| `TOKEN_INVALID` / `TOKEN_EXCHANGE_REJECTED` | Reauthenticate and replace the access token; terminal until changed |
| `TOKEN_EXCHANGE_UNAVAILABLE` | Temporary exchange failure; retry with backoff and check proxy/network |
| `AUTH_CHECKPOINT_REQUIRED` | Complete interactive Facebook verification; automatic retries stopped |
| `MQTT_NOT_CONNECTED` | Start listener and wait for ready; inspect proxy/network |
| Timeout / unknown outcome | Reconcile state; do not blindly resend |
| Edit ACK but old text | Known readback limitation; use a separate final status message |
| Missing retired method | Read migration guide; do not assume a replacement is equivalent |
| MCP invalid JSON | Use the CLI; keep application logs off protocol stdout |
| Stale vendor code | Update snapshot/version and lockfile, reinstall, restart |

## Migration

Import `facebook-api-mcp` instead of older FCA package names. Remove old vendor
dependencies and update the application lockfile. Environment overrides use
`FACEBOOK_*` rather than `NEXUS_*`; the old `NEXUS_FCA_*` pacing names become
`FACEBOOK_SAFE_MODE`, `FACEBOOK_ULTRA_SAFE_MODE`, `FACEBOOK_ALLOW_LIST` and
`FACEBOOK_BLOCK_LIST`. Preserve an existing private device identity.

- `deleteMessage(messageIDs, threadID, callback?)` now requires thread context.
- Edits wait for LS response and report `verified: false`; no automatic resend.
- Themes require numeric IDs and MQTT. Listener returns a stop handle; typing
  returns a stop function with `.started` Promise.
- External cookie POST/environment mirroring was removed.
- Removed obsolete names: `cancelFriendRequest`, `deleteComment`,
  `getThreadPictures`, `handleFriendRequest`, `searchForThread`, `sendComment`,
  `unfriend`, `listenNotification`, `listenRealtime`, `listenSpeed`, and incomplete
  `getUID`/`getAccess`. Use documented comment/notification/listener methods where
  semantics match. Thread-search/shared-photo enumeration has no certified equivalent.

## Development and release

Preserve [upstream notices](../ATTRIBUTION.md). Keep callback/Promise contracts,
validate before effects, and distinguish protocol evidence from inference.
Add focused offline regressions for changed behavior. Private live captures stay
outside the source tree.

```sh
npm ci
npm run docs:generate
npm test
npm run typecheck
npm audit --audit-level=low
npm pack
```

The generator updates sections inside API_REFERENCE.md and MCP.md. Package tests
check the runtime manifest, API assembly and MCP cleanup. Install the tarball in a
clean consumer and run its checks. CI uses one Ubuntu 24.04 / Node.js 24 job,
including the dependency audit. Publishing reuses that job instead of running
duplicate push validation; other branches and pull requests use it directly.
remote CI and publishing need the actual repository/publisher configuration.
Local packing does not publish or reserve a name. Version each vendor snapshot
and retain LICENSE and ATTRIBUTION.md.

### GitHub npm publishing

`.github/workflows/publish.yml` validates the package on pushes to `main`, `v*`
tags, or manual dispatch. It publishes only when that version is absent on npm.
Increment `package.json` and its lockfile together before a release. Tags must
match `v<package-version>`. Prereleases such as `3.5.0-rc.3` use npm's `next`
dist-tag; stable releases use `latest`. Update `CHANGELOG.md`, `README.md` and
docs in the same release commit.

Configure either npm trusted publishing for your actual GitHub owner/repository
and workflow filename `publish.yml` (allow direct `npm publish`), or a GitHub
Actions secret `NPM_TOKEN` with package publishing permission. An initial package
may require token/manual publication before configuring its trusted publisher.
The workflow uses Node 24/npm 11, sets the actual repository URL from
`GITHUB_REPOSITORY`, and publishes with provenance from a public GitHub repository.
It never retries by dropping provenance. A publish failure needs investigation.
After publication it creates a GitHub release at the tested commit, marking
prereleases appropriately. Repository and npm authorization must be configured
by the owner; local checks cannot verify those remote permissions.

Checklist for the `facebook-api-mcp` `3.5.0-rc.3` release:

1. Run `npm ci`, `npm test`, `npm run typecheck`, `npm run audit` and
   `npm pack --dry-run`; confirm the packed files exclude tests and private
   state and include `lib/auth/AccessTokenLogin.js`.
2. Commit the changes on `main`, then tag and push `v3.5.0-rc.3` to GitHub
   (`git push origin main`, `git push origin v3.5.0-rc.3`). The tag must equal
   `v` plus `package.json` version; the workflow publishes `3.5.0-rc.3` under
   the `next` tag and creates the GitHub release.
3. If publishing manually instead of through the workflow, authenticate with
   `npm login` (or `NODE_AUTH_TOKEN`), run `npm publish --access public --tag next`
   for this prerelease (use `--tag latest` for a stable version), then verify
   `npm view facebook-api-mcp@next version` and `npm view facebook-api-mcp dist-tags`.
4. For a GitHub-only install before npm publication, push `main` and verify
   `npm install github:tas33n/facebook-api-mcp` resolves, or pin the commit/tag
   with `github:tas33n/facebook-api-mcp#v3.5.0-rc.3`.
5. Update consuming applications (such as Chika) to the published version/tag
   and refresh their lockfiles; never copy private `node_modules` as a release.

Local checks and packing do not publish, tag, push, or modify npm/GitHub remote
state.
