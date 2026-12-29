"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const utils = require("../utils");

const nested = (id, offset, length) => ({ data: { Gb: { asMap: { data: { 0: { asMap: { data: {
  id: { asLong: id }, offset: { asLong: String(offset) }, length: { asLong: String(length) },
} } } } } } } });
const legacy = (id, offset, length) => ({ prng: JSON.stringify([{ i: id, o: offset, l: length }]) });

function message(messageId, body, { data, metadata } = {}) {
  return { body, data, attachments: [], participants: ["10", "20"], messageMetadata: {
    messageId, actorFbId: "10", timestamp: "1", threadKey: { threadFbId: "99" }, ...(metadata && { data: metadata }),
  } };
}

function replyEvent(reply, original) {
  const filename = require.resolve("../src/listenMqtt");
  const context = vm.createContext({ require: createRequire(filename), module: { exports: {} }, exports: {}, process, console, Buffer, setTimeout, clearTimeout, setInterval, clearInterval, URL });
  vm.runInContext(fs.readFileSync(filename, "utf8"), context, { filename });
  const payload = JSON.stringify({ deltas: [{ deltaMessageReply: { message: reply, repliedToMessage: original } }] });
  const delta = { class: "ClientPayload", payload: [...Buffer.from(payload)] };
  const events = [];
  context.parseDelta({}, {}, { userID: "1", globalOptions: { selfListen: true } }, (error, event) => { assert.ifError(error); events.push(event); }, { delta });
  assert.equal(events.length, 1);
  return JSON.parse(JSON.stringify(events[0]));
}

test("replies expose mentions sent in either format", () => {
  const event = replyEvent(
    message("m2", "hi @Bob", { metadata: nested("20", 3, 4) }),
    message("m1", "hey @Ann", { data: legacy("30", 4, 4) }),
  );
  assert.equal(event.type, "message_reply");
  assert.deepEqual(event.mentions, { 20: "@Bob" });
  assert.deepEqual(event.messageReply.mentions, { 30: "@Ann" });

  const swapped = replyEvent(
    message("m2", "hi @Bob", { data: legacy("20", 3, 4) }),
    message("m1", "hey @Ann", { metadata: nested("30", 4, 4) }),
  );
  assert.deepEqual(swapped.mentions, { 20: "@Bob" });
  assert.deepEqual(swapped.messageReply.mentions, { 30: "@Ann" });
});

test("missing or malformed mention data yields no mentions", () => {
  assert.deepEqual(utils.parseDeltaMentions(undefined), {});
  assert.deepEqual(utils.parseDeltaMentions(message("m1", "hi")), {});
  assert.deepEqual(utils.parseDeltaMentions(message("m1", "hi", { data: { prng: "{" } })), {});
});
