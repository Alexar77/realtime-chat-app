import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestServer } from "./helpers.js";

let app;
before(async () => { app = await startTestServer(); });
after(() => app.stop());

const register = (username, password) => app.call("POST", "/register", { body: { username, password } });
const login = (username, password) => app.call("POST", "/login", { body: { username, password } });

test("a new user is logged in right away", async () => {
  const { status, data, setCookie } = await register("Anna", "correct horse");
  assert.equal(status, 201);
  assert.equal(data.username, "Anna");
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  const me = await app.call("GET", "/me", { cookie: setCookie.split(";")[0] });
  assert.deepEqual(me.data, data);
});

test("the password never leaves the server", async () => {
  const { data, setCookie } = await register("secretive", "correct horse");
  const me = await app.call("GET", "/me", { cookie: setCookie.split(";")[0] });
  assert.deepEqual(Object.keys(data).sort(), ["id", "username"]);
  assert.deepEqual(Object.keys(me.data).sort(), ["id", "username"]);
});

test("names that differ only in capitals are the same name", async () => {
  await register("Maria", "correct horse");
  assert.equal((await register("mARIA", "another password")).status, 409);
  assert.equal((await login("maria", "correct horse")).status, 200);
});

test("ten people who want the same name at the same moment: one gets it", async () => {
  const results = await Promise.all(Array.from({ length: 10 }, () => register("popular", "correct horse")));
  const statuses = results.map((result) => result.status).sort();
  assert.deepEqual(statuses, [201, ...Array(9).fill(409)]);
});

test("Greek names work", async () => {
  assert.equal((await register("Νίκος", "correct horse")).status, 201);
  assert.equal((await login("νίκος", "correct horse")).status, 200);
});

test("bad names and passwords are refused", async () => {
  for (const [username, password] of [
    ["ab", "correct horse"], ["a".repeat(21), "correct horse"], ["with space", "correct horse"],
    ["<script>", "correct horse"], ["shortpass", "1234567"], ["longpass", "x".repeat(73)],
    [undefined, "correct horse"], ["nopass", undefined], [{ $ne: null }, "correct horse"],
  ]) assert.equal((await register(username, password)).status, 400, `${JSON.stringify(username)} / ${password}`);
});

test("a wrong password and an unknown user get the same answer", async () => {
  await register("george", "correct horse");
  const wrong = await login("george", "wrong password");
  const unknown = await login("nobody-here", "wrong password");
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(wrong.data, unknown.data);
});

test("a database command is not accepted as a password", async () => {
  assert.equal((await login("george", { $ne: null })).status, 400);
});

test("nothing works without a login, or with a made-up one", async () => {
  for (const cookie of [undefined, "session=made.up.value"]) {
    for (const path of ["/me", "/chats", "/users?search=a"]) {
      assert.equal((await app.call("GET", path, { cookie })).status, 401);
    }
  }
});

test("logout removes the cookie", async () => {
  const { status, setCookie } = await app.call("POST", "/logout");
  assert.equal(status, 204);
  assert.match(setCookie, /session=;/);
});

test("broken JSON gives 400 and unknown addresses 404", async () => {
  const broken = await fetch(`${app.base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
  assert.equal(broken.status, 400);
  const { cookie } = await app.addUser("lost");
  assert.equal((await app.call("GET", "/nothing", { cookie })).status, 404);
});

test("the health check answers without a login", async () => {
  assert.deepEqual((await app.call("GET", "/health")).data, { ok: true });
});
