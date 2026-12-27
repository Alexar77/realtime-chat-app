import { randomUUID } from "node:crypto";
import { MongoMemoryServer } from "mongodb-memory-server";
import { io } from "socket.io-client";
import { startServer } from "../src/app.js";

// Every test file gets its own server and its own temporary database
export async function startTestServer(settings) {
  const mongo = await MongoMemoryServer.create();
  const server = await startServer({
    port: 0,
    mongoUri: mongo.getUri("chat"),
    jwtSecret: "only-for-tests",
    secureCookies: false,
    trustProxy: 0,
    loginLimit: 1000,
    ...settings,
  });
  const base = `http://localhost:${server.port}`;

  const call = async (method, path, { cookie, body } = {}) => {
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...(cookie && { Cookie: cookie }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      data: text ? JSON.parse(text) : null,
      setCookie: response.headers.get("set-cookie"),
    };
  };

  const addUser = async (username) => {
    const { data, setCookie, status } = await call("POST", "/register", { body: { username, password: "correct horse" } });
    if (status !== 201) throw new Error(`Could not register ${username}: ${data.message}`);
    const cookie = setCookie.split(";")[0];
    return {
      ...data,
      cookie,
      get: (path) => call("GET", path, { cookie }),
      post: (path, body) => call("POST", path, { cookie, body }),
      openChat: async (other) => (await call("POST", "/chats", { cookie, body: { userId: other.id } })).data,
      send: (chat, text, clientId = randomUUID()) =>
        call("POST", `/chats/${chat.id}/messages`, { cookie, body: { text, clientId } }),
    };
  };

  const sockets = [];
  const connect = (cookie) => {
    const socket = io(base, { extraHeaders: { Cookie: cookie }, reconnection: false, transports: ["websocket"], forceNew: true });
    sockets.push(socket);
    return socket;
  };

  return {
    base,
    call,
    addUser,
    connect,
    async stop() {
      sockets.forEach((socket) => socket.close());
      await server.close();
      await mongo.stop();
    },
  };
}

// Waits for one event, and fails when it does not come
export const event = (socket, name, matches = () => true) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No "${name}" event`)), 3000);
    socket.on(name, function check(data) {
      if (!matches(data)) return;
      clearTimeout(timer);
      socket.off(name, check);
      resolve(data);
    });
  });

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
