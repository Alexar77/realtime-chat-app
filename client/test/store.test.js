import assert from "node:assert/strict";
import { test } from "node:test";
import { createState, reducer } from "../src/store.js";

const me = { id: "me", username: "anna" };
const message = (number, senderId = "bill", chatId = "chat1") => ({
  id: String(number).padStart(4, "0"), chatId, senderId, clientId: `client-${number}`, text: `Text ${number}`, createdAt: "2026-01-01T10:00:00Z",
});
const chat = (id, changes) => ({ id, with: { id: `friend-of-${id}`, username: id }, online: false, lastMessage: null, unread: 0, readByOther: null, ...changes });
const run = (state, ...actions) => actions.reduce(reducer, state);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => message(from + i));
const start = run(createState(me), { type: "chats", chats: [chat("chat1"), chat("chat2")] },
  { type: "latest-page", chatId: "chat1", page: { messages: [], hasMore: false } });
const texts = (state) => state.threads.chat1.messages.map((one) => one.text);
const chatOf = (state, id = "chat1") => state.chats.find((one) => one.id === id);

test("the answer and the live event of the same message show it once", () => {
  const saved = { ...message(1, "me"), clientId: "mine" };
  const state = run(start, { type: "sending", chatId: "chat1", clientId: "mine", text: "Text 1" }, { type: "message", message: saved }, { type: "message", message: saved });
  assert.deepEqual(state.threads.chat1.messages, [saved]);
});

test("a message that fails after it was saved stays saved", () => {
  // The live event came, but the answer to the request got lost
  const saved = { ...message(1, "me"), clientId: "mine" };
  const state = run(start, { type: "sending", chatId: "chat1", clientId: "mine", text: "Text 1" }, { type: "message", message: saved },
    { type: "send-failed", chatId: "chat1", clientId: "mine", error: "No connection", canRepeat: true }, { type: "sending", chatId: "chat1", clientId: "mine", text: "Text 1" });
  assert.deepEqual(state.threads.chat1.messages, [saved]);
});

test("a failed message can be sent again in the same place", () => {
  const failed = run(start, { type: "sending", chatId: "chat1", clientId: "a", text: "First" }, { type: "sending", chatId: "chat1", clientId: "b", text: "Second" },
    { type: "send-failed", chatId: "chat1", clientId: "a", error: "No connection", canRepeat: true });
  assert.equal(failed.threads.chat1.messages[0].status, "failed");
  const again = run(failed, { type: "sending", chatId: "chat1", clientId: "a", text: "First" });
  assert.deepEqual(again.threads.chat1.messages.map((one) => [one.text, one.status]), [["First", "sending"], ["Second", "sending"]]);
});

test("messages are in order, even when they arrive in another order", () => {
  const state = run(start, { type: "message", message: message(3) }, { type: "message", message: message(1) }, { type: "message", message: message(2) });
  assert.deepEqual(texts(state), ["Text 1", "Text 2", "Text 3"]);
  assert.equal(chatOf(state).lastMessage.text, "Text 3");
});

test("a live message that comes while the page loads is not lost", () => {
  const state = run(start, { type: "message", message: message(5) }, { type: "latest-page", chatId: "chat1", page: { messages: range(1, 4), hasMore: false } });
  assert.deepEqual(texts(state), ["Text 1", "Text 2", "Text 3", "Text 4", "Text 5"]);
});

test("older messages are added in front", () => {
  const state = run(start, { type: "latest-page", chatId: "chat1", page: { messages: range(3, 4), hasMore: true } },
    { type: "older-page", chatId: "chat1", page: { messages: range(1, 2), hasMore: false } });
  assert.deepEqual(texts(state), ["Text 1", "Text 2", "Text 3", "Text 4"]);
  assert.equal(state.threads.chat1.hasMore, false);
});

test("after a short time offline, the messages on screen stay", () => {
  const before = run(start, { type: "latest-page", chatId: "chat1", page: { messages: range(3, 5), hasMore: true } },
    { type: "older-page", chatId: "chat1", page: { messages: range(1, 2), hasMore: false } });
  const state = run(before, { type: "latest-page", chatId: "chat1", page: { messages: range(4, 7), hasMore: true } });
  assert.equal(texts(state).length, 7);
  assert.equal(state.threads.chat1.hasMore, false); // The beginning of the chat is already here
});

test("after a long time offline, no hole is hidden in the chat", () => {
  const before = run(start, { type: "latest-page", chatId: "chat1", page: { messages: range(1, 3), hasMore: false } }, { type: "sending", chatId: "chat1", clientId: "x", text: "Waiting" });
  const state = run(before, { type: "latest-page", chatId: "chat1", page: { messages: range(50, 52), hasMore: true } });
  assert.deepEqual(texts(state), ["Text 50", "Text 51", "Text 52", "Waiting"]);
  assert.equal(state.threads.chat1.hasMore, true);
});

test("unread counts each message once, and never your own", () => {
  const state = run(start, { type: "message", message: message(1) }, { type: "message", message: message(1) }, { type: "message", message: message(2, "me") }, { type: "message", message: message(3) });
  assert.equal(chatOf(state).unread, 2);
});

test("reading clears the number, but not for a message that came later", () => {
  const two = run(start, { type: "message", message: message(1) }, { type: "message", message: message(2) });
  assert.equal(chatOf(run(two, { type: "read", chatId: "chat1", userId: "me", messageId: "0001" })).unread, 2);
  assert.equal(chatOf(run(two, { type: "read", chatId: "chat1", userId: "me", messageId: "0002" })).unread, 0);
});

test("the chat with the newest message moves to the top", () => {
  const state = run(start, { type: "message", message: message(1, "bill", "chat1") }, { type: "message", message: message(2, "carl", "chat2") });
  assert.deepEqual(state.chats.map((one) => one.id), ["chat2", "chat1"]);
});

test("typing ends when the message arrives or the connection is lost", () => {
  const typing = run(start, { type: "typing", chatId: "chat1", typing: true });
  assert.equal(run(typing, { type: "message", message: message(1) }).typing.chat1, false);
  assert.deepEqual(run(typing, { type: "connection", connected: false }).typing, {});
});

test("online status changes for the right person", () => {
  const state = run(start, { type: "presence", userId: "friend-of-chat2", online: true });
  assert.equal(chatOf(state, "chat1").online, false);
  assert.equal(chatOf(state, "chat2").online, true);
});
