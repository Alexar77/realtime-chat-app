import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { io } from "socket.io-client";
import { api } from "./api.js";
import { createState, reducer } from "./store.js";

// crypto.randomUUID works only on https and localhost. This works everywhere
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");

function usePageVisible() {
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}

// Connects the data in store.js with the server
export function useChat(me, onLoggedOut) {
  const [state, dispatch] = useReducer(reducer, me, createState);
  const [problem, setProblem] = useState(null);
  const visible = usePageVisible();
  const latest = useRef(state);
  const socketRef = useRef(null);
  const queues = useRef({}); // chatId -> the message that is being sent now
  const lastTyping = useRef({ chatId: null, time: 0 });

  useEffect(() => {
    latest.current = state;
  });

  // Runs a request, and shows a problem instead of hiding it
  const attempt = useCallback(
    async (work) => {
      try {
        const result = await work();
        setProblem(null);
        return result;
      } catch (error) {
        if (error.status === 401) onLoggedOut();
        else setProblem(error.message);
        return null;
      }
    },
    [onLoggedOut],
  );

  const loadChats = useCallback(async () => {
    const chats = await attempt(api.chats);
    if (chats) dispatch({ type: "chats", chats });
  }, [attempt]);

  const loadLatest = useCallback(
    async (chatId) => {
      const page = await attempt(() => api.messages(chatId));
      if (page) dispatch({ type: "latest-page", chatId, page });
    },
    [attempt],
  );

  const deliver = useCallback(
    (chatId, clientId, text) => {
      dispatch({ type: "sending", chatId, clientId, text });
      const send = async () => {
        try {
          dispatch({ type: "message", message: await api.send(chatId, clientId, text) });
        } catch (error) {
          if (error.status === 401) return onLoggedOut();
          // Without an answer, nobody knows if the message was saved. Sending it again is safe,
          // because it keeps its id and the server saves each id once
          dispatch({ type: "send-failed", chatId, clientId, error: error.message, canRepeat: error.status === 0 });
        }
      };
      // One at a time, so quick messages arrive in the order they were written
      queues.current[chatId] = (queues.current[chatId] ?? Promise.resolve()).then(send);
    },
    [onLoggedOut],
  );

  useEffect(() => {
    const socket = io({ transports: ["websocket"] });
    const typingTimers = {};
    socketRef.current = socket;

    socket.on("connect", () => {
      dispatch({ type: "connection", connected: true });
      // Anything could have happened while the connection was away
      const { openId, threads } = latest.current;
      loadChats();
      if (openId) loadLatest(openId);
      for (const [chatId, { messages }] of Object.entries(threads)) {
        for (const message of messages) {
          if (message.status === "failed" && message.canRepeat) deliver(chatId, message.clientId, message.text);
        }
      }
    });
    socket.on("disconnect", (reason) => {
      dispatch({ type: "connection", connected: false });
      // The server ends the connection when the login ends. Socket.IO does not try again by itself
      // after that, so ask once more: the answer is then "not logged in"
      if (reason === "io server disconnect") socket.connect();
    });
    socket.on("connect_error", (error) => {
      if (error.message === "not logged in") onLoggedOut();
      else if (!latest.current.chats) loadChats(); // Show the chats even when only the live connection fails
    });
    socket.on("message", (message) => {
      dispatch({ type: "message", message });
      if (!latest.current.chats?.some((chat) => chat.id === message.chatId)) loadChats(); // A new chat
    });
    socket.on("read", (read) => dispatch({ type: "read", ...read }));
    socket.on("presence", (presence) => dispatch({ type: "presence", ...presence }));
    socket.on("typing", ({ chatId }) => {
      dispatch({ type: "typing", chatId, typing: true });
      clearTimeout(typingTimers[chatId]);
      typingTimers[chatId] = setTimeout(() => dispatch({ type: "typing", chatId, typing: false }), 3000);
    });

    return () => {
      Object.values(typingTimers).forEach(clearTimeout);
      socket.close();
    };
  }, [deliver, loadChats, loadLatest, onLoggedOut]);

  // The open chat is read while the page is really on screen
  const { openId } = state;
  const unread = state.chats?.find((chat) => chat.id === openId)?.unread ?? 0;
  const lastId = state.threads[openId]?.messages.findLast((message) => message.id)?.id;
  useEffect(() => {
    if (!visible || !unread || !lastId) return;
    api.markRead(openId, lastId).catch(() => {}); // Tried again with the next message
  }, [visible, unread, lastId, openId]);

  return {
    state,
    problem,
    async startChat(user) {
      const chat = await attempt(() => api.openChat(user.id));
      if (chat) {
        dispatch({ type: "open", chat });
        loadLatest(chat.id);
      }
    },
    openChat(chat) {
      dispatch({ type: "open", chat });
      loadLatest(chat.id);
    },
    closeChat: () => dispatch({ type: "close" }),
    async loadOlder(chatId) {
      const oldest = latest.current.threads[chatId]?.messages[0]?.id;
      const page = oldest && (await attempt(() => api.messages(chatId, oldest)));
      if (page) dispatch({ type: "older-page", chatId, page });
    },
    send(chatId, text) {
      lastTyping.current.time = 0; // The next message starts with a new "typing…"
      deliver(chatId, newId(), text);
    },
    sendAgain: (chatId, message) => deliver(chatId, message.clientId, message.text),
    typing(chatId) {
      const last = lastTyping.current;
      if (last.chatId === chatId && Date.now() - last.time < 2000) return;
      lastTyping.current = { chatId, time: Date.now() };
      if (socketRef.current?.connected) socketRef.current.emit("typing", chatId);
    },
  };
}
