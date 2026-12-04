import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = await readFile(new URL("./index.html", import.meta.url), "utf8");
const [, script] = html.match(/<script type="module">([\s\S]*?)<\/script>/);

for (const outcome of ["success", "network error"]) {
  test(`late ${outcome} leaves the latest manual review visible`, async () => {
    let submit;
    const result = { textContent: "Предыдущий черновик" };
    const elements = {
      form: { addEventListener: (_, listener) => { submit = listener; } },
      "#message": { value: "Первая заявка", addEventListener() {} },
      "#result": result,
    };
    const requests = [];
    runInNewContext(script, {
      AbortSignal,
      document: { querySelector: (selector) => elements[selector] },
      fetch: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    });

    const event = { preventDefault() {} };
    const first = submit(event);
    assert.equal(result.textContent, "Обрабатываем заявку…");
    elements["#message"].value = "Вторая заявка";
    const second = submit(event);
    assert.equal(requests.length, 2);

    requests[1].resolve({ json: async () => ({ status: "manual_review", topic: null, draft: null }) });
    await second;
    const notice = "Не удалось подготовить черновик. Проверьте заявку вручную.";
    assert.equal(result.textContent, notice);

    if (outcome === "success") {
      requests[0].resolve({ json: async () => ({
        status: "ready", topic: "other", draft: "Запоздалый черновик",
      }) });
    } else {
      requests[0].reject(new Error("Network error"));
    }
    await first;
    assert.equal(result.textContent, notice);
  });
}

test("a hung request is aborted and the form offers a retry", async () => {
  let submit;
  const controller = new AbortController();
  const result = { textContent: "Предыдущий черновик" };
  const elements = {
    form: { addEventListener: (_, listener) => { submit = listener; } },
    "#message": { value: "Заявка", addEventListener() {} },
    "#result": result,
  };
  runInNewContext(script, {
    document: { querySelector: (selector) => elements[selector] },
    AbortSignal: { timeout(ms) {
      assert.equal(ms, 5_000);
      return controller.signal;
    } },
    fetch: (_url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  });
  const submission = submit({ preventDefault() {} });
  assert.equal(result.textContent, "Обрабатываем заявку…");
  controller.abort();
  await submission;
  assert.equal(result.textContent, "Не удалось обработать заявку. Попробуйте ещё раз.");
});

test("Enter submits once and Shift+Enter preserves the newline", () => {
  let keydown;
  let submissions = 0;
  let prevented = 0;
  const elements = {
    form: { addEventListener() {}, requestSubmit: () => { submissions++; } },
    "#message": { addEventListener: (_, listener) => { keydown = listener; } },
    "#result": { textContent: "" },
  };
  runInNewContext(script, {
    document: { querySelector: (selector) => elements[selector] },
  });

  const enter = { key: "Enter", preventDefault: () => { prevented++; } };
  keydown({ ...enter, shiftKey: true });
  keydown({ ...enter, isComposing: true });
  assert.equal(submissions, 0);
  assert.equal(prevented, 0);

  keydown(enter);
  keydown({ ...enter, repeat: true });
  assert.equal(submissions, 1);
  assert.equal(prevented, 2);
});
