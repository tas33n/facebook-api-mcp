"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const { PassThrough, Readable } = require("node:stream");
const utils = require("../utils");

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("fixture")]);

async function withServer(run) {
  const server = http.createServer((req, res) => {
    if (req.url === "/chunked") {
      res.write(PNG.subarray(0, 5));
      return res.end(PNG.subarray(5));
    }
    const chunks = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      res.end(JSON.stringify({
        declared: Number(req.headers["content-length"]), received: body.length, intact: body.includes(PNG),
        filename: /filename="([^"]*)"/.exec(body.toString("latin1"))?.[1],
      }));
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(origin, async stream => {
      const response = await utils.postFormData(`${origin}/upload`, utils.getJar(), { upload_1024: stream, voice_clip: "true" }, {}, {});
      assert.equal(response.statusCode, 200);
      const result = JSON.parse(response.body);
      assert.equal(result.declared, result.received);
      return result;
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

test("streams without a known length upload with a declared length and a filename", () => withServer(async (origin, upload) => {
  const generated = new PassThrough();
  generated.end(PNG);
  assert.deepEqual(await upload(generated).then(r => [r.intact, r.filename]), [true, "attachment.png"]);

  const named = Object.assign(Readable.from([PNG]), { path: "cards/rank.png" });
  assert.deepEqual(await upload(named).then(r => [r.intact, r.filename]), [true, "rank.png"]);

  const chunked = await new Promise((resolve, reject) => http.get(`${origin}/chunked`, resolve).on("error", reject));
  assert.equal(chunked.headers["content-length"], undefined);
  assert.equal((await upload(chunked)).intact, true);
}));

test("file streams still upload directly", () => withServer(async (_origin, upload) => {
  assert.equal((await upload(fs.createReadStream(__filename))).filename, "upload-streams.test.js");
}));

test("empty and failing streams reject instead of sending a request", async () => {
  const send = stream => utils.postFormData("http://127.0.0.1:1/", utils.getJar(), { upload_1024: stream }, {}, {});
  await assert.rejects(send(Readable.from([])), /Attachment stream is empty/);
  const broken = new Readable({ read() { this.destroy(new Error("source failed")); } });
  await assert.rejects(send(broken), /source failed/);
});
