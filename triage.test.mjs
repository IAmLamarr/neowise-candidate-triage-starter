import assert from "node:assert/strict";
import { once } from "node:events";
import { after, test } from "node:test";

process.env.PORT = "0";
const { server } = await import("./server.mjs");
after(() => new Promise((resolve) => server.close(resolve)));
if (!server.listening) await once(server, "listening");
const endpoint = `http://127.0.0.1:${server.address().port}/api/triage`;

async function post(body) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return { status: response.status, body: await response.json() };
}

for (const [topic, text] of [
  ["delivery", "Когда будет доставка?"],
  ["pricing", "Какая цена?"],
  ["other", "Хочу задать вопрос"],
]) {
  test(`valid request returns a ready draft for ${topic}`, async () => {
    const { status, body } = await post(JSON.stringify({ text }));
    assert.equal(status, 200);
    assert.equal(body.status, "ready");
    assert.equal(body.topic, topic);
    assert.equal(typeof body.draft, "string");
    assert.ok(body.draft.trim());
  });
}

test("invalid inputs return HTTP 400", async () => {
  for (const body of ["", "{", "null", "{}", '{"text":42}', '{"text":""}', '{"text":"  "}']) {
    assert.deepEqual(await post(body), { status: 400, body: { status: "invalid_input" } });
  }
});

for (const marker of [
  "[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]", "[bad-topic] [empty-draft]",
]) {
  test(`${marker} sends the request to manual review`, async () => {
    const started = performance.now();
    assert.deepEqual(await post(JSON.stringify({ text: marker })), {
      status: 200,
      body: { status: "manual_review", topic: null, draft: null },
    });
    if (marker === "[timeout]") {
      assert.ok(performance.now() - started < 1_000, "Expected a response before the mock delay ends");
    }
  });
}
