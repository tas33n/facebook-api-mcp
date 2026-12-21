"use strict";

/**
 * Access-token login example. Set FACEBOOK_ACCESS_TOKEN to a plain Graph token
 * (EAA...). Device, machine and expected-account values are optional; when
 * FACEBOOK_APP_STATE_PATH is set, rotated cookies are checkpointed there.
 */
const fs = require("node:fs");
const path = require("node:path");
const login = require("..");
const { disposeApi } = require("../lib/mcp");

async function main() {
  const accessToken = process.env.FACEBOOK_ACCESS_TOKEN;
  if (!accessToken || !accessToken.trim()) {
    throw new Error("Set FACEBOOK_ACCESS_TOKEN to a Facebook user access token.");
  }
  const appStatePath = process.env.FACEBOOK_APP_STATE_PATH;
  const api = await login({
    accessToken,
    deviceId: process.env.FACEBOOK_TOKEN_DEVICE_ID || undefined,
    machineId: process.env.FACEBOOK_TOKEN_MACHINE_ID || undefined,
    userID: process.env.FACEBOOK_TOKEN_USER_ID || undefined,
    ...(appStatePath && path.isAbsolute(appStatePath)
      ? { appStatePath }
      : {})
  }, {
    emitReady: false,
    listenEvents: false,
    autoMarkRead: false,
    autoMarkDelivery: false,
    cookieRefreshIntervalMs: 1_800_000
  });
  try {
    process.stdout.write(`${JSON.stringify({
      loggedIn: true,
      userID: api.getCurrentUserID(),
      cookieCheckpoint: Boolean(appStatePath && fs.existsSync(appStatePath))
    })}\n`);
  } finally {
    await disposeApi(api);
  }
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write(`${JSON.stringify({
      loggedIn: false,
      errorCode: error && error.code ? error.code : null
    })}\n`);
    process.exitCode = 1;
  });
}

module.exports = { main };
