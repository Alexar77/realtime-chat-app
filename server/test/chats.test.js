import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { openChat } from "../src/chats.js";
import { Chat, Message } from "../src/models.js";
import { startTestServer } from "./helpers.js";

let app, number = 0;
before(async () => { app = await startTestServer(); });
after(() => app.stop());

// New people for every test, so the tests do not depend on each other
const people = (...names) => Promise.all(names.map((name) => app.addUser(`${name}${++number}`)));
const page = async (user, chat, before) =>
  (await user.get(`/chats/${chat.id}/messages${before ? `?before=${before}` : ""}`)).data;

test("both people see the same chat and its messages", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  assert.equal(chat.with.username, bill.username);
  assert.equal((await bill.openChat(anna)).id, chat.id);
  assert.equal((await anna.send(chat, "  Hello Bill  ")).status, 201);
  const { messages, hasMore } = await page(bill, chat);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].text, "Hello Bill");
  assert.equal(messages[0].senderId, anna.id);
  assert.equal(hasMore, false);
});

// This calls the function directly. Over HTTP the requests arrive a little apart, and the test
// would pass even with the unsafe way ("look for the chat, then create it").
test("two people who open the same chat at the same moment get one chat", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chats = await Promise.all(
    Array.from({ length: 40 }, (_, i) => (i % 2 ? openChat(anna.id, bill.id) : openChat(bill.id, anna.id))),
  );
  assert.equal(new Set(chats.map((chat) => chat.id)).size, 1);
  assert.equal(await Chat.countDocuments({ members: anna.id }), 1);
});

test("the database itself refuses a second chat for the same two people", async () => {
  const [anna, bill] = await people("anna", "bill");
  await anna.openChat(bill);
  const { pair, members } = await Chat.findOne({ members: anna.id });
  await assert.rejects(Chat.create({ pair, members }), { code: 11000 });
});

test("a message that is sent again is saved once", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  const clientId = randomUUID();
  const results = await Promise.all(Array.from({ length: 20 }, () => anna.send(chat, "Only once", clientId)));
  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(results.filter((result) => result.status === 200).length, 19);
  assert.equal(new Set(results.map((result) => result.data.id)).size, 1);
  assert.equal(await Message.countDocuments({ chat: chat.id }), 1);
});

test("the same message id from two people does not mix", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  const clientId = randomUUID();
  await anna.send(chat, "From Anna", clientId);
  assert.equal((await bill.send(chat, "From Bill", clientId)).data.text, "From Bill");
});

test("other people cannot read, write or mark messages", async () => {
  const [anna, bill, eve] = await people("anna", "bill", "eve");
  const chat = await anna.openChat(bill);
  const { data: message } = await anna.send(chat, "Private");
  assert.equal((await eve.get(`/chats/${chat.id}/messages`)).status, 404);
  assert.equal((await eve.send(chat, "Hi")).status, 404);
  assert.equal((await eve.post(`/chats/${chat.id}/read`, { messageId: message.id })).status, 404);
  assert.deepEqual((await eve.get("/chats")).data, []);
});

test("long chats come in pages, without gaps or copies", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  await Message.insertMany(Array.from({ length: 120 }, (_, i) => ({ chat: chat.id, sender: anna.id, clientId: `message-${i}`, text: String(i) })));
  const last = await page(bill, chat);
  const middle = await page(bill, chat, last.messages[0].id);
  const first = await page(bill, chat, middle.messages[0].id);
  assert.deepEqual([last.hasMore, middle.hasMore, first.hasMore], [true, true, false]);
  const all = [...first.messages, ...middle.messages, ...last.messages].map((message) => Number(message.text));
  assert.deepEqual(all, Array.from({ length: 120 }, (_, i) => i));
});

test("unread messages are counted, and reading them clears the number", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  await anna.send(chat, "One");
  const { data: two } = await anna.send(chat, "Two");
  const own = async (user) => (await user.get("/chats")).data[0];
  assert.equal((await own(bill)).unread, 2);
  assert.equal((await own(anna)).unread, 0); // Your own messages are never unread
  assert.equal((await bill.post(`/chats/${chat.id}/read`, { messageId: two.id })).status, 204);
  assert.equal((await own(bill)).unread, 0);
  assert.equal((await own(anna)).readByOther, two.id);
});

test("a late request cannot make read messages unread again", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  const { data: one } = await anna.send(chat, "One");
  const { data: two } = await anna.send(chat, "Two");
  await bill.post(`/chats/${chat.id}/read`, { messageId: two.id });
  await bill.post(`/chats/${chat.id}/read`, { messageId: one.id });
  assert.equal((await bill.get("/chats")).data[0].unread, 0);
});

test("a message of another chat cannot be marked as read here", async () => {
  const [anna, bill, carl] = await people("anna", "bill", "carl");
  const [first, second] = [await anna.openChat(bill), await anna.openChat(carl)];
  const { data: message } = await anna.send(second, "For Carl");
  assert.equal((await bill.post(`/chats/${first.id}/read`, { messageId: message.id })).status, 404);
});

test("the chat with the newest message comes first", async () => {
  const [anna, bill, carl] = await people("anna", "bill", "carl");
  const withBill = await anna.openChat(bill);
  const withCarl = await anna.openChat(carl);
  await carl.send(withCarl, "First");
  await bill.send(withBill, "Second");
  const { data } = await anna.get("/chats");
  assert.deepEqual(data.map((chat) => chat.with.username), [bill.username, carl.username]);
  assert.equal(data[0].lastMessage.text, "Second");
});

test("bad messages are refused", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  assert.equal((await anna.send(chat, "   ")).status, 400);
  assert.equal((await anna.send(chat, { $gt: "" })).status, 400);
  assert.equal((await anna.send(chat, "x".repeat(2001))).status, 400);
  assert.equal((await anna.send(chat, "No id", "")).status, 400);
  assert.equal((await anna.send(chat, "x".repeat(2000))).status, 201);
});

test("wrong ids give 404, and a chat with yourself 400", async () => {
  const [anna] = await people("anna");
  assert.equal((await anna.get("/chats/abc/messages")).status, 404);
  assert.equal((await anna.get(`/chats/${"0".repeat(24)}/messages`)).status, 404);
  assert.equal((await anna.post("/chats", { userId: "0".repeat(24) })).status, 404);
  assert.equal((await anna.post("/chats", { userId: { $ne: null } })).status, 404);
  assert.equal((await anna.post("/chats", { userId: anna.id })).status, 400);
});

test("search finds the start of a name, but not yourself", async () => {
  const [searcher] = await people("zoe");
  await app.addUser("Zorro");
  const search = async (text) => (await searcher.get(`/users?search=${encodeURIComponent(text)}`)).data.map((user) => user.username);
  assert.deepEqual(await search("zo"), ["Zorro"]);
  assert.deepEqual(await search("orro"), []);
  assert.deepEqual(await search(".*"), []);
  assert.deepEqual(await search("("), []);
  assert.deepEqual(await search(" "), []);
});
