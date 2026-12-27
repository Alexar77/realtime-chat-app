// Real people in real browsers: every person gets their own Chrome window.
// Uses a temporary server, or the one in BASE_URL.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";

const PORT = 3917;
const base = process.env.BASE_URL ?? `http://localhost:${PORT}`;
const PASSWORD = "correct horse";
let browser, server;

before(async () => {
  if (!process.env.BASE_URL) {
    server = spawn(process.execPath, ["server/demo.js"], { env: { ...process.env, PORT, LOGIN_LIMIT: 1000 }, stdio: "inherit" });
  }
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/health`).then((response) => response.ok, () => false)) break;
    if (i === 150) throw new Error("The server did not start");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => {
  await browser?.close();
  server?.kill();
});

async function join(name, options) {
  const username = `${name}_${randomUUID().slice(0, 6)}`;
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.problems = [];
  page.on("pageerror", (error) => page.problems.push(error.message));
  page.on("dialog", (dialog) => { page.problems.push(`dialog: ${dialog.message()}`); dialog.dismiss(); });
  await page.goto(base);
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("No chats yet").waitFor();
  return { username, context, page };
}
async function startChat(from, to) {
  await from.page.getByRole("searchbox").fill(to.username);
  await from.page.getByRole("button", { name: to.username }).click();
  await from.page.getByRole("heading", { name: to.username }).waitFor();
}
async function write(person, text) {
  await person.page.getByPlaceholder("Write a message").fill(text);
  await person.page.keyboard.press("Enter");
}
const bubble = (person, text) => person.page.locator(".message", { hasText: text });
const row = (person, other) => person.page.getByRole("navigation").getByRole("button", { name: other.username });

test("two people chat live", async () => {
  const [anna, bill] = [await join("anna"), await join("bill")];
  await startChat(anna, bill);
  await anna.page.locator(".status", { hasText: "online" }).waitFor();

  await write(anna, "Hi Bill!");
  await bubble(anna, "Hi Bill!").getByText("Sent").waitFor();
  await row(bill, anna).getByText("Hi Bill!").waitFor(); // The new chat appears by itself
  await row(bill, anna).locator(".badge", { hasText: "1" }).waitFor();
  assert.equal(await bill.page.title(), "(1) Chat");

  await row(bill, anna).click();
  await bubble(bill, "Hi Bill!").waitFor();
  await bubble(anna, "Hi Bill!").getByText("Seen").waitFor();
  assert.equal(await bill.page.title(), "Chat");

  await bill.page.getByPlaceholder("Write a message").pressSequentially("Hey");
  await anna.page.locator(".status", { hasText: "typing…" }).waitFor();
  await bill.page.keyboard.press("Shift+Enter");
  await bill.page.keyboard.type("Second line");
  await bill.page.keyboard.press("Enter");
  assert.equal(await bubble(anna, "Hey").locator("p").innerText(), "Hey\nSecond line");

  await bill.page.keyboard.type("P"); // Writing again right after sending
  await anna.page.locator(".status", { hasText: "typing…" }).waitFor();

  await bill.context.close();
  await anna.page.locator(".status", { hasText: "offline" }).waitFor();
  assert.deepEqual(anna.page.problems, []);
});

test("quick messages stay in order, and code is shown as text", async () => {
  const [anna, bill] = [await join("anna"), await join("bill")];
  await startChat(anna, bill);
  await startChat(bill, anna);
  const texts = [...Array.from({ length: 12 }, (_, i) => `Number ${i + 1}.`), "<img src=x onerror=alert(1)>"];
  for (const text of texts) await write(anna, text);
  await bubble(bill, "onerror").waitFor();
  assert.deepEqual(await bill.page.locator(".message p").allInnerTexts(), texts);
  assert.deepEqual([...anna.page.problems, ...bill.page.problems], []);
});

test("a message whose answer got lost can be sent again, and arrives once", async () => {
  const [anna, bill] = [await join("anna"), await join("bill")];
  await startChat(anna, bill);
  await startChat(bill, anna);
  await anna.page.getByText("Say hello").waitFor();

  // The server cannot be reached
  await anna.page.route("**/messages", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await write(anna, "Can you hear me?");
  await anna.page.getByText("Not sent.").waitFor();
  assert.equal(await bubble(bill, "Can you hear me?").count(), 0);
  await anna.page.unroute("**/messages");
  await anna.page.getByRole("button", { name: "Send again" }).click();
  await bubble(bill, "Can you hear me?").waitFor();
  await anna.page.getByText("Not sent.").waitFor({ state: "detached" });

  // The server saves the message, but its answer never comes back. The same message is sent twice
  const { status, copies } = await anna.page.evaluate(async () => {
    const [{ id }] = await (await fetch("/api/chats")).json();
    const send = () => fetch(`/api/chats/${id}/messages`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: "same-message", text: "Just once" }),
    });
    const status = [(await send()).status, (await send()).status];
    const { messages } = await (await fetch(`/api/chats/${id}/messages`)).json();
    return { status, copies: messages.filter((message) => message.text === "Just once").length };
  });
  assert.deepEqual(status, [201, 200]);
  assert.equal(copies, 1);
  await bubble(bill, "Just once").waitFor();
  assert.equal(await bubble(bill, "Just once").count(), 1);
});

test("a long chat keeps your place when older messages load", async () => {
  const [anna, bill] = [await join("anna"), await join("bill")];
  await startChat(anna, bill);
  await write(anna, "Message 0.");
  await bubble(anna, "Message 0.").getByText("Sent").waitFor();
  await startChat(bill, anna);
  for (let i = 1; i <= 60; i++) {
    const person = i % 2 ? anna : bill;
    await person.page.evaluate(async (text) => {
      const [{ id }] = await (await fetch("/api/chats")).json();
      await fetch(`/api/chats/${id}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: `client-${text.replace(/\W/g, "")}`, text }),
      });
    }, `Message ${i}.`);
  }
  await anna.page.reload(); // Still logged in
  await row(anna, bill).click();
  await bubble(anna, "Message 60.").waitFor();
  const box = anna.page.locator(".messages");
  const distance = () => box.evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight);
  assert.ok((await distance()) < 5, "opens at the newest message");
  assert.equal(await anna.page.locator(".message").count(), 50);

  await box.evaluate((e) => { e.scrollTop = 0; });
  const place = () => bubble(anna, "Message 11.").evaluate((e) => e.getBoundingClientRect().top);
  const placeBefore = await place();
  await anna.page.getByRole("button", { name: "Show older messages" }).click();
  await bubble(anna, "Message 0.").waitFor();
  assert.equal(await anna.page.locator(".message").count(), 61);
  assert.ok(Math.abs((await place()) - placeBefore) < 60, "the text on screen does not jump");

  await write(bill, "Something new"); // Does not pull you down while you read
  await bubble(anna, "Something new").waitFor();
  assert.ok((await distance()) > 200);
});

test("on a phone you see the list or the chat", async () => {
  const anna = await join("anna", { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const bill = await join("bill");
  await startChat(anna, bill);
  assert.equal(await anna.page.getByRole("searchbox").isVisible(), false);
  await write(anna, "From my phone");
  await bubble(anna, "From my phone").waitFor();
  assert.equal(await anna.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await anna.page.getByRole("button", { name: "Back to all chats" }).click();
  await row(anna, bill).getByText("You: From my phone").waitFor();
});

test("login, wrong password and logout", async () => {
  const anna = await join("anna");
  await anna.page.getByRole("button", { name: "Log out" }).click();
  await anna.page.getByRole("heading", { name: "Log in to chat" }).waitFor();
  await anna.page.getByLabel("Username").fill(anna.username);
  await anna.page.getByLabel("Password").fill("wrong password");
  await anna.page.getByRole("button", { name: "Log in" }).click();
  await anna.page.getByText("Wrong username or password.").waitFor();
  await anna.page.getByLabel("Password").fill(PASSWORD);
  await anna.page.getByRole("button", { name: "Log in" }).click();
  await anna.page.getByText("No chats yet").waitFor();
  assert.equal(await anna.page.evaluate(() => document.cookie), "", "scripts cannot read the login");
});

test("logging out in one tab logs out the other tabs too", async () => {
  const [anna, bill] = [await join("anna"), await join("bill")];
  await startChat(anna, bill);
  const secondTab = await anna.context.newPage();
  await secondTab.goto(base);
  await secondTab.getByRole("button", { name: "Log out" }).click();
  await anna.page.getByRole("heading", { name: "Log in to chat" }).waitFor({ timeout: 3000 });
  assert.equal(await anna.page.getByText(bill.username).count(), 0);
});
