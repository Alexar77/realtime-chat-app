import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestServer } from "./helpers.js";

let app;
before(async () => { app = await startTestServer({ loginLimit: 5 }); });
after(() => app.stop());

test("guessing passwords is stopped after a few tries", async () => {
  await app.addUser("target");
  const statuses = [];
  for (let i = 0; i < 7; i++) {
    statuses.push((await app.call("POST", "/login", { body: { username: "target", password: `guess-${i}` } })).status);
  }
  assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429, 429]);
});

test("one person cannot flood a chat, and others can still write", async () => {
  const [anna, bill] = [await app.addUser("anna"), await app.addUser("bill")];
  const chat = await anna.openChat(bill);
  const statuses = (await Promise.all(Array.from({ length: 50 }, (_, i) => anna.send(chat, `Spam ${i}`)))).map((r) => r.status);
  assert.equal(statuses.filter((status) => status === 201).length, 40);
  assert.equal(statuses.filter((status) => status === 429).length, 10);
  assert.equal((await bill.send(chat, "Stop that")).status, 201);
});
