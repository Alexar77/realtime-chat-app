import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import mongoose from "mongoose";
import * as auth from "./auth.js";
import * as chats from "./chats.js";
import { createLive } from "./live.js";
import { Chat, Message, User } from "./models.js";

const PAGE = fileURLToPath(new URL("../../client/dist", import.meta.url));

export async function startServer(config) {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000 });
  // The unique indexes keep the data correct, so they must exist before the first request
  await Promise.all([User.init(), Chat.init(), Message.init()]);

  const app = express();
  const server = createServer(app);
  const sessions = auth.createSessions(config);
  const live = createLive(server, sessions);

  app.set("trust proxy", config.trustProxy);
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use(express.json({ limit: "20kb" }));

  const limit = (options) =>
    rateLimit({ standardHeaders: true, legacyHeaders: false, message: { message: "Too many tries. Wait a little." }, ...options });
  const loginLimit = limit({ windowMs: 15 * 60_000, limit: config.loginLimit, skipSuccessfulRequests: true });
  const registerLimit = limit({ windowMs: 60 * 60_000, limit: config.loginLimit });
  const messageLimit = limit({ windowMs: 10_000, limit: 40, keyGenerator: (req) => req.userId });

  const api = express.Router();
  app.use("/api", api);

  api.get("/health", (req, res) => {
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ ok });
  });
  api.post("/register", registerLimit, async (req, res) => {
    const user = await auth.register(req.body);
    sessions.start(res, user);
    res.status(201).json(auth.publicUser(user));
  });
  api.post("/login", loginLimit, async (req, res) => {
    const user = await auth.login(req.body);
    sessions.start(res, user);
    res.json(auth.publicUser(user));
  });
  api.post("/logout", (req, res) => {
    sessions.end(res);
    res.status(204).end();
  });

  // Everything below needs a login
  api.use((req, res, next) => {
    const session = sessions.read(req);
    if (!session) return res.status(401).json({ message: "Log in first." });
    req.userId = session.userId;
    next();
  });
  api.param("chatId", async (req, res, next, chatId) => {
    req.chat = await chats.findOwnChat(chatId, req.userId);
    next();
  });
  const withOnline = (chat) => ({ ...chat, online: live.isOnline(chat.with.id) });

  api.get("/me", async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) return res.status(401).json({ message: "Log in first." });
    res.json(auth.publicUser(user));
  });
  api.get("/users", async (req, res) => {
    res.json(await chats.searchUsers(req.userId, req.query.search));
  });
  api.get("/chats", async (req, res) => {
    res.json((await chats.listChats(req.userId)).map(withOnline));
  });
  api.post("/chats", async (req, res) => {
    res.json(withOnline(await chats.openChat(req.userId, req.body?.userId)));
  });
  api.get("/chats/:chatId/messages", async (req, res) => {
    res.json(await chats.listMessages(req.chat, req.query.before));
  });
  api.post("/chats/:chatId/messages", messageLimit, async (req, res) => {
    const { message, isNew } = await chats.sendMessage(req.chat, req.userId, req.body);
    if (isNew) live.toMembers(req.chat, "message", message);
    res.status(isNew ? 201 : 200).json(message);
  });
  api.post("/chats/:chatId/read", async (req, res) => {
    const read = await chats.markRead(req.chat, req.userId, req.body?.messageId);
    live.toMembers(req.chat, "read", read);
    res.status(204).end();
  });
  api.use((req, res) => res.status(404).json({ message: "Not found." }));

  // The built page, so one server and one address are enough
  if (existsSync(PAGE)) app.use(express.static(PAGE));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status ?? 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ message: status < 500 ? error.message : "Something went wrong. Try again." });
  });

  await new Promise((resolve, reject) => server.once("error", reject).listen(config.port, resolve));

  return {
    port: server.address().port,
    async close() {
      await live.close();
      await mongoose.disconnect();
    },
  };
}
