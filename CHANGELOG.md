# Changelog

## Unreleased

- Upload attachment streams whose length `form-data` cannot measure (canvas,
  `PassThrough`, chunked HTTP responses) by buffering them first; they previously
  failed with an empty `RequestError` or HTTP 400.
- Parse mentions in `message_reply` events and `messageReply` from both the legacy
  and the nested metadata format, as `message` events already do.

## 3.5.0-rc.3 — 2026-12-21

- Add access-token login: exchange an eligible Facebook user token for
  server-issued cookies, require `c_user`/`xs` plus an authenticated web
  bootstrap and matching account, and keep the token out of errors/logs.
- Token-mode renewal re-exchanges the token when cookies are missing, near
  expiry or after `SESSION_EXPIRED`, validates the new cookies in a temporary jar
  for the same account, and swaps them only after validation. Terminal token
  errors stop automatic retries; `TOKEN_EXCHANGE_UNAVAILABLE` is retryable.
- Document token credentials/options, renewal, terminal errors and
  GitHub/npm release steps; add a token-login example.
- Replace `cheerio` with the lighter `htmlparser2` for Open Graph metadata
  extraction and refresh locked `ws`/`cross-spawn` patch versions so the CI
  audit gate passes with no known vulnerabilities.
- Fix a listener that stays "ready" but stops receiving messages after a
  reconnect: the MQTT device id is now kept for the whole process even when
  `FACEBOOK_DEVICE_FILE` cannot be written (a write failure is logged instead of
  silently generating a new device id on every reconnect), and `/t_ms` sync
  errors (`errorCode`) recreate the sync queue via a fresh sequence id instead
  of emitting `ready`. Repeated sync failures report `stop_listen` to the host.
- `npm run typecheck` passes `--ignoreConfig`, so a checkout nested inside
  another TypeScript project (for example as a host-application submodule)
  no longer fails with TS5112 because of the parent `tsconfig.json`.

## 3.5.0-rc.2 — unreleased

- Facebook API MCP identity, with preserved Nexus-FCA
  and foundational facebook-chat-api MIT notices and contribution attribution.
- Remove obsolete quarantined implementations and incomplete external UID lookup;
  move private audit/live scripts outside source. Keep maintained offline tests.
- Repair messaging completion, edit/pin correlation, sharing, attachment validation,
  pagination and optional send queues; stop ambiguous write replays.
- Restore MQTT mute/remove-for-me/admin/participant operations with explicit
  verification limits. Add seven curated messaging MCP tools.
- Add method-oriented reference, generated API/tool indexes, setup/migration,
  command/agent prompts and embedded/standalone MCP examples.
- Replace legacy runtime environment names with FACEBOOK_* settings.

## 3.5.0-rc.1 — unpublished predecessor

- Add curated stdio MCP, publishing/discovery/notifications, durable engagement
  reconciliation and acknowledged scan checkpoints, publication verification,
  cookie persistence, MQTT 5 compatibility and release contract tests.

Inherited implementations retain original credit; see ATTRIBUTION.md.
