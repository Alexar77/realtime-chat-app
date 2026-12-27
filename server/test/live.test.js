import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { event, pause, startTestServer } from "./helpers.js";

let app, number = 0;
before(async () => { app = await startTestServer(); });
after(() => app.stop());

const people = (...names) => Promise.all(names.map((name) => app.addUser(`${name}${++number}`)));
const online = async (user) => {
  const socket = app.connect(user.cookie);
  await event(socket, "connect");
  return socket;
};

test("a message arrives live to every open tab of both people, and to nobody else", async () => {
  const [anna, bill, eve] = await people("anna", "bill", "eve");
  const chat = await anna.openChat(bill);
  const [annaTab, billTab, billPhone, eveTab] = await Promise.all([anna, bill, bill, eve].map(online));
  let eveHeard = false;
  eveTab.onAny(() => { eveHeard = true; });
  const arrivals = [annaTab, billTab, billPhone].map((socket) => event(socket, "message"));
  const { data } = await anna.send(chat, "Live");
  for (const message of await Promise.all(arrivals)) assert.deepEqual(message, data);
  await pause(100);
  assert.equal(eveHeard, false);
});

test("a message that is sent again does not arrive again", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  const tab = await online(bill);
  let count = 0;
  tab.on("message", () => { count++; });
  const clientId = randomUUID();
  await Promise.all(Array.from({ length: 5 }, () => anna.send(chat, "Once", clientId)));
  await pause(200);
  assert.equal(count, 1);
});

test("the other person sees when messages are read", async () => {
  const [anna, bill] = await people("anna", "bill");
  const chat = await anna.openChat(bill);
  const tab = await online(anna);
  const { data: message } = await anna.send(chat, "Read me");
  const read = event(tab, "read");
  await bill.post(`/chats/${chat.id}/read`, { messageId: message.id });
  assert.deepEqual(await read, { chatId: chat.id, userId: bill.id, messageId: message.id });
});

test("typing reaches only the other person, and only in your own chats", async () => {
  const [anna, bill, eve] = await people("anna", "bill", "eve");
  const chat = await anna.openChat(bill);
  const [annaTab, billTab, eveTab] = await Promise.all([anna, bill, eve].map(online));
  let count = 0;
  billTab.on("typing", () => { count++; });
  eveTab.emit("typing", chat.id);
  eveTab.emit("typing", { $ne: null });
  await pause(150);
  assert.equal(count, 0);
  const typing = event(billTab, "typing");
  annaTab.emit("typing", chat.id);
  assert.deepEqual(await typing, { chatId: chat.id });
});

test("a person is offline only when the last tab closes", async () => {
  const [anna, bill] = await people("anna", "bill");
  await anna.openChat(bill);
  const annaTab = await online(anna);
  const isBill = (data) => data.userId === bill.id;
  const cameOnline = event(annaTab, "presence", isBill);
  const firstTab = await online(bill);
  const secondTab = await online(bill);
  assert.equal((await cameOnline).online, true);
  assert.equal((await anna.get("/chats")).data[0].online, true);

  firstTab.close();
  await pause(150);
  assert.equal((await anna.get("/chats")).data[0].online, true);

  const wentOffline = event(annaTab, "presence", isBill);
  secondTab.close();
  assert.equal((await wentOffline).online, false);
  assert.equal((await anna.get("/chats")).data[0].online, false);
});

test("a live connection without a valid login is refused", async () => {
  for (const cookie of ["", "session=made.up.value"]) {
    assert.equal((await event(app.connect(cookie), "connect_error")).message, "not logged in");
  }
});

test("the live connection ends when the login ends", async () => {
  const [anna] = await people("anna");
  const token = jwt.sign({}, "only-for-tests", { subject: anna.id, expiresIn: 2 });
  const tab = app.connect(`session=${token}`);
  await event(tab, "connect");
  assert.equal(await event(tab, "disconnect"), "io server disconnect");
  assert.equal((await app.call("GET", "/chats", { cookie: `session=${token}` })).status, 401);
});
