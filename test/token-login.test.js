"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { AccessTokenLogin } = require("../lib/auth/AccessTokenLogin");
const { CookieSession, importCookies } = require("../lib/auth/CookieSession");
const utils = require("../utils");

const futureSeconds = () => Math.floor(Date.now() / 1000) + 86400;
const cookie = (name, value, extra = {}) => ({
  name, value, domain: "facebook.com", path: "/", expirationDate: futureSeconds(), ...extra
});

function fakePost(results) {
  const calls = [];
  const post = async (url, body, config) => {
    calls.push({ url, body, config });
    const next = results.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { post, calls };
}

test("AccessTokenLogin sends the evidenced exchange request and imports cookies", async () => {
  const { post, calls } = fakePost([{
    status: 200,
    data: {
      uid: "10001",
      access_token: "rotated-token",
      session_cookies: [cookie("c_user", "10001"), cookie("xs", "session")]
    }
  }]);
  const login = new AccessTokenLogin(
    { accessToken: " user-token ", deviceId: "device-1", userID: "10001" },
    { httpPost: post }
  );
  const cookies = await login.exchange();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://b-graph.facebook.com/auth/create_session_for_app");
  const form = new URLSearchParams(calls[0].body);
  assert.equal(form.get("access_token"), "user-token");
  assert.equal(form.get("generate_session_cookies"), "1");
  assert.equal(form.get("new_app_id"), "350685531728");
  assert.equal(form.get("device_id"), "device-1");
  assert.equal(form.get("generate_machine_id"), "1");
  assert.deepEqual(
    cookies.map(c => c.key).sort(),
    ["c_user", "xs"]
  );
  assert.equal(login.userID, "10001");
});

test("AccessTokenLogin classifies rejected tokens without echoing the token", async () => {
  const cases = [
    [{ status: 400, data: { error: { code: 190, message: "bad token user-token" } } }, "TOKEN_INVALID"],
    [{ status: 400, data: { error: { code: 1, error_subcode: 459 } } }, "AUTH_CHECKPOINT_REQUIRED"],
    [{ status: 400, data: { error: { code: 1, error_subcode: 490 } } }, "AUTH_CHECKPOINT_REQUIRED"],
    [{ status: 200, data: { error_code: 406 } }, "AUTH_CHECKPOINT_REQUIRED"],
    [{ status: 200, data: { uid: "10001" } }, "TOKEN_COOKIES_MISSING"],
    [{ status: 200, data: { session_cookies: [cookie("c_user", "10001")] } }, "TOKEN_COOKIES_MISSING"],
    [{ status: 403, data: { error: { code: 10 } } }, "TOKEN_EXCHANGE_REJECTED"]
  ];
  for (const [response, code] of cases) {
    const { post } = fakePost([response]);
    const login = new AccessTokenLogin({ accessToken: "secret-user-token" }, { httpPost: post });
    await assert.rejects(login.exchange(), error => {
      assert.equal(error.code, code);
      assert.equal(String(error.message).includes("secret-user-token"), false);
      return true;
    });
  }
});

test("AccessTokenLogin rejects a different account and i_user shadowed sessions", async () => {
  const mismatch = fakePost([{
    status: 200,
    data: { session_cookies: [cookie("c_user", "20002"), cookie("xs", "session")] }
  }]);
  await assert.rejects(
    new AccessTokenLogin({ accessToken: "t", userID: "10001" }, { httpPost: mismatch.post }).exchange(),
    { code: "TOKEN_ACCOUNT_MISMATCH" }
  );
  const shadowed = fakePost([{
    status: 200,
    data: { session_cookies: [cookie("c_user", "10001"), cookie("xs", "session"), cookie("i_user", "20002")] }
  }]);
  await assert.rejects(
    new AccessTokenLogin({ accessToken: "t" }, { httpPost: shadowed.post }).exchange(),
    { code: "TOKEN_ACCOUNT_MISMATCH" }
  );
});

test("AccessTokenLogin coalesces concurrent exchanges and stops retrying terminal errors", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const login = new AccessTokenLogin({ accessToken: "t" }, {
    httpPost: async () => {
      calls += 1;
      await gate;
      return { status: 400, data: { error: { code: 190 } } };
    }
  });
  const first = login.exchange();
  const second = login.exchange();
  release();
  await assert.rejects(first, { code: "TOKEN_INVALID" });
  await assert.rejects(second, { code: "TOKEN_INVALID" });
  await assert.rejects(login.exchange(), { code: "TOKEN_INVALID" });
  assert.equal(calls, 1);
});

test("AccessTokenLogin treats transport failures as retryable unavailable errors", async () => {
  const { post } = fakePost([new Error("connect ECONNREFUSED secret-user-token")]);
  const login = new AccessTokenLogin({ accessToken: "secret-user-token" }, { httpPost: post });
  await assert.rejects(login.exchange(), error => {
    assert.equal(error.code, "TOKEN_EXCHANGE_UNAVAILABLE");
    assert.equal(error.message.includes("secret-user-token"), false);
    return true;
  });
});

test("CookieSession renewal runs for missing cookies and after SESSION_EXPIRED", async () => {
  const ctx = { jar: utils.getJar(), userID: "10001", loggedIn: true, globalOptions: {}, appStatePath: undefined };
  let renewals = 0;
  let expired = false;
  const api = {
    refreshFb_dtsg: async () => {
      if (expired) throw Object.assign(new Error("expired"), { code: "SESSION_EXPIRED" });
    }
  };
  const session = new CookieSession(ctx, api, utils, async () => {
    renewals += 1;
    expired = false;
    importCookies(ctx.jar, [cookie("c_user", "10001"), cookie("xs", `s${renewals}`)]);
  });
  try {
    // No c_user/xs yet: renewal happens before the dtsg refresh.
    await session.refresh();
    assert.equal(renewals, 1);
    // Fresh cookies: no renewal.
    await session.refresh();
    assert.equal(renewals, 1);
    // Facebook rejects the session: renew once and retry the dtsg refresh.
    expired = true;
    await session.refresh();
    assert.equal(renewals, 2);
  } finally {
    session.dispose();
  }
});

test("CookieSession stops renewing after a terminal token error", async () => {
  const ctx = { jar: utils.getJar(), userID: "10001", loggedIn: true, globalOptions: {}, appStatePath: undefined };
  let renewals = 0;
  const renew = async () => {
    renewals += 1;
    ctx.loggedIn = true;
    const error = Object.assign(new Error("checkpoint"), { code: "AUTH_CHECKPOINT_REQUIRED" });
    throw error;
  };
  const session = new CookieSession(ctx, { refreshFb_dtsg: async () => ({}) }, utils, renew);
  try {
    await assert.rejects(session.refresh(), { code: "AUTH_CHECKPOINT_REQUIRED" });
    await assert.rejects(session.refresh(), { code: "AUTH_CHECKPOINT_REQUIRED" });
    assert.equal(renewals, 1);
    assert.equal(ctx.loggedIn, false);
  } finally {
    session.dispose();
  }
});
