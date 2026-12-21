"use strict";

const axios = require("axios");
const { randomUUID } = require("node:crypto");
const ProxyManager = require("../network/ProxyManager");
const utils = require("../../utils");
const { importCookies, snapshot } = require("./CookieSession");

const terminalCodes = new Set([
  "TOKEN_INVALID", "TOKEN_EXCHANGE_REJECTED", "TOKEN_COOKIES_MISSING",
  "TOKEN_ACCOUNT_MISMATCH", "AUTH_CHECKPOINT_REQUIRED", "TOKEN_WEB_SESSION_INVALID"
]);
const failure = (code, message) => Object.assign(new Error(message), { code });

// Static protocol evidence: Facebook 591.1.0.61.56 AuthenticateSsoMethod.
// Server eligibility is authoritative; this does not decode or mint cookies.
class AccessTokenLogin {
  #token;
  #pending = null;
  #lastError = null;
  #retryAfter = 0;

  constructor(credentials, options = {}) {
    if (typeof credentials.accessToken !== "string" || !credentials.accessToken.trim()) {
      throw failure("TOKEN_INVALID", "A nonempty Facebook access token is required");
    }
    this.#token = credentials.accessToken.trim();
    this.deviceId = credentials.deviceId || randomUUID();
    this.machineId = credentials.machineId || null;
    this.userID = credentials.userID ? String(credentials.userID) : null;
    this.options = options;
  }

  exchange(expectedUserID = this.userID) {
    if (this.#pending) return this.#pending;
    if (this.#lastError && (terminalCodes.has(this.#lastError.code) || Date.now() < this.#retryAfter)) {
      return Promise.reject(this.#lastError);
    }
    this.#pending = this.request(expectedUserID).catch(error => {
      // Never retain an HTTP error carrying request headers/body (the token).
      const safe = terminalCodes.has(error.code) || error.code === "TOKEN_EXCHANGE_UNAVAILABLE"
        ? error : failure("TOKEN_EXCHANGE_UNAVAILABLE", "Facebook token exchange is temporarily unavailable");
      this.#lastError = safe;
      this.#retryAfter = Date.now() + 60_000;
      throw safe;
    }).finally(() => { this.#pending = null; });
    return this.#pending;
  }

  async request(expectedUserID) {
    const proxy = this.options.proxy ? new ProxyManager(this.options.proxy) : ProxyManager.fromEnv();
    const form = new URLSearchParams({
      access_token: this.#token, format: "json", new_app_id: "350685531728",
      generate_session_cookies: "1", device_id: this.deviceId
    });
    if (this.machineId) form.set("machine_id", this.machineId);
    else form.set("generate_machine_id", "1");
    let response;
    try {
      const post = typeof this.options.httpPost === "function" ? this.options.httpPost : axios.post;
      response = await post("https://b-graph.facebook.com/auth/create_session_for_app", form.toString(), {
        ...proxy.getAxiosConfig(),
        timeout: Math.min(Math.max(Number(this.options.requestTimeoutMs) || 30_000, 1_000), 60_000),
        maxRedirects: 0,
        maxContentLength: 1024 * 1024,
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        validateStatus: () => true
      });
    } catch {
      throw failure("TOKEN_EXCHANGE_UNAVAILABLE", "Facebook token exchange is temporarily unavailable");
    }
    const data = response.data;
    const code = Number(data?.error?.code ?? data?.error_code);
    const subcode = Number(data?.error?.error_subcode);
    if ([459, 490].includes(subcode) || code === 406) {
      throw failure("AUTH_CHECKPOINT_REQUIRED", "Facebook requires interactive account verification");
    }
    if (code === 190 || code === 102) {
      throw failure("TOKEN_INVALID", "Facebook rejected the access token; replace it after reauthentication");
    }
    if (response.status === 429 || response.status >= 500 || [4, 17, 32, 613].includes(code)) {
      throw failure("TOKEN_EXCHANGE_UNAVAILABLE", "Facebook token exchange is temporarily unavailable");
    }
    if (response.status !== 200 || data?.error || data?.error_code) {
      throw failure("TOKEN_EXCHANGE_REJECTED", "Facebook did not authorize the token-to-cookie exchange");
    }
    if (!Array.isArray(data?.session_cookies)) {
      throw failure("TOKEN_COOKIES_MISSING", "Facebook returned no usable session cookies");
    }
    const jar = utils.getJar();
    try { importCookies(jar, data.session_cookies); } catch {
      throw failure("TOKEN_COOKIES_MISSING", "Facebook returned invalid session cookies");
    }
    const cookies = jar.getCookies("https://www.facebook.com/");
    const uid = cookies.find(cookie => cookie.key === "c_user")?.value;
    const xs = cookies.find(cookie => cookie.key === "xs")?.value;
    if (!uid || !/^\d+$/.test(uid) || !xs) {
      throw failure("TOKEN_COOKIES_MISSING", "Facebook returned no usable session cookies");
    }
    if ((expectedUserID && uid !== String(expectedUserID)) || (data.uid != null && uid !== String(data.uid)) || cookies.some(c => c.key === "i_user")) {
      throw failure("TOKEN_ACCOUNT_MISMATCH", "Facebook token cookies belong to a different account");
    }
    this.userID = uid;
    if (typeof data.access_token === "string" && data.access_token) this.#token = data.access_token;
    if (typeof data.machine_id === "string" && data.machine_id) this.machineId = data.machine_id;
    this.#lastError = null;
    return snapshot(jar);
  }

  static assertWebResponse(response) {
    const url = String(response.url || "");
    const html = String(response.body || "");
    if (/\/(checkpoint|recover)(?:[/?#]|$)/i.test(url) || /checkpointSubmitButton/i.test(html)) {
      throw failure("AUTH_CHECKPOINT_REQUIRED", "Facebook requires interactive account verification");
    }
    if (/\/login(?:[/.?#]|$)/i.test(url) || /id=["']login_form["']/i.test(html)) {
      throw failure("TOKEN_WEB_SESSION_INVALID", "Facebook did not accept the exchanged cookies for web login");
    }
    if (response.statusCode !== 200) {
      throw failure("TOKEN_EXCHANGE_UNAVAILABLE", "Facebook web session bootstrap is temporarily unavailable");
    }
  }
}

module.exports = { AccessTokenLogin, terminalCodes, failure };
