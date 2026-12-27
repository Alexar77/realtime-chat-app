import { Server } from "socket.io";
import { findOwnChat } from "./chats.js";
import { Chat } from "./models.js";

const room = (userId) => `user:${userId}`;

// The live connection: new messages, who is online, who is typing.
// It keeps who is online in memory, so it works with one copy of the server.
export function createLive(httpServer, sessions) {
  const io = new Server(httpServer, { serveClient: false, maxHttpBufferSize: 10_000 });
  const connections = new Map(); // userId -> number of open tabs
  let closing = false;

  io.use((socket, next) => {
    const session = sessions.read(socket.request);
    if (!session) return next(new Error("not logged in"));
    socket.data = session;
    next();
  });

  const tellContacts = async (userId, online) => {
    const chats = await Chat.find({ members: userId }).select("members");
    const contacts = chats.map((chat) => chat.members.find((member) => !member.equals(userId)));
    if (contacts.length) io.to(contacts.map(room)).emit("presence", { userId, online });
  };

  io.on("connection", (socket) => {
    const { userId, expiresAt } = socket.data;
    const report = (error) => console.error("Live connection:", error);
    socket.join(room(userId));

    const count = (connections.get(userId) ?? 0) + 1;
    connections.set(userId, count);
    if (count === 1) tellContacts(userId, true).catch(report);

    const expiry = setTimeout(() => socket.disconnect(true), expiresAt - Date.now());

    socket.on("typing", async (chatId) => {
      try {
        const chat = await findOwnChat(chatId, userId);
        const other = chat.members.find((member) => !member.equals(userId));
        io.to(room(other)).emit("typing", { chatId: String(chat._id) });
      } catch (error) {
        if (!error.status) report(error); // Not one of this user's chats: ignore it
      }
    });

    socket.on("disconnect", () => {
      clearTimeout(expiry);
      if (closing) return;
      const left = connections.get(userId) - 1;
      if (left > 0) return connections.set(userId, left);
      connections.delete(userId);
      tellContacts(userId, false).catch(report);
    });
  });

  return {
    close() {
      closing = true;
      return io.close(); // Also closes the HTTP server
    },
    isOnline: (userId) => connections.has(String(userId)),
    // To every open tab of every member, also to the sender's other tabs
    toMembers: (chat, event, data) => io.to(chat.members.map(room)).emit(event, data),
  };
}
