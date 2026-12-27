// All the chat data of the page, and every way it can change. No React and no network here,
// so the difficult cases (copies, wrong order, lost connection) are easy to test.

export const createState = (me) => ({
  me,
  connected: false,
  chats: null, // null until the first list arrives
  openId: null,
  threads: {}, // chatId -> { messages, hasMore }
  typing: {}, // chatId -> true while the other person types
});

// The same message can arrive as an answer, as a live event, or both. This tells which are the same
const keyOf = (message) => `${message.senderId}:${message.clientId}`;

function mergeMessages(...lists) {
  const byKey = new Map();
  for (const message of lists.flat()) {
    if (message.id || !byKey.get(keyOf(message))?.id) byKey.set(keyOf(message), message);
  }
  const all = [...byKey.values()];
  const saved = all.filter((message) => message.id).sort((a, b) => (a.id < b.id ? -1 : 1));
  return [...saved, ...all.filter((message) => !message.id)]; // Not saved yet: at the end
}

const sortChats = (chats) => {
  const newest = (chat) => chat.lastMessage?.id ?? chat.id;
  return [...chats].sort((a, b) => (newest(a) < newest(b) ? 1 : -1));
};

const changeChat = (state, chatId, change) => ({
  ...state,
  chats: state.chats?.map((chat) => (chat.id === chatId ? { ...chat, ...change(chat) } : chat)) ?? null,
});

const changeThread = (state, chatId, change) => {
  const thread = state.threads[chatId];
  return thread ? { ...state, threads: { ...state.threads, [chatId]: { ...thread, ...change(thread) } } } : state;
};

function addLatestPage(thread, page) {
  if (!thread) return page;
  const start = page.messages[0]?.id;
  const known = thread.messages.filter((message) => message.id);
  // After a long time offline, messages can be missing between the ones on screen and this page.
  // Then the old ones go away, and scrolling up loads them again without a hole
  const hole = page.hasMore && !known.some((message) => message.id >= start);
  const keep = hole ? thread.messages.filter((message) => !message.id) : thread.messages;
  const hasOlder = !hole && known.some((message) => message.id < start);
  return { messages: mergeMessages(keep, page.messages), hasMore: hasOlder ? thread.hasMore : page.hasMore };
}

export function reducer(state, action) {
  switch (action.type) {
    case "connection":
      return { ...state, connected: action.connected, typing: {} };

    case "chats":
      return { ...state, chats: sortChats(action.chats) };

    case "open": {
      const others = (state.chats ?? []).filter((chat) => chat.id !== action.chat.id);
      return { ...state, openId: action.chat.id, chats: sortChats([...others, action.chat]) };
    }
    case "close":
      return { ...state, openId: null };

    case "latest-page":
      return {
        ...state,
        threads: { ...state.threads, [action.chatId]: addLatestPage(state.threads[action.chatId], action.page) },
      };
    case "older-page":
      return changeThread(state, action.chatId, (thread) => ({
        messages: mergeMessages(thread.messages, action.page.messages),
        hasMore: action.page.hasMore,
      }));

    case "sending":
      return changeThread(state, action.chatId, (thread) => {
        const message = { senderId: state.me.id, clientId: action.clientId, text: action.text, status: "sending" };
        const known = thread.messages.some((other) => keyOf(other) === keyOf(message));
        return {
          messages: known
            ? thread.messages.map((other) => (keyOf(other) === keyOf(message) && !other.id ? message : other))
            : [...thread.messages, message],
        };
      });
    case "send-failed":
      return changeThread(state, action.chatId, (thread) => ({
        messages: thread.messages.map((message) =>
          message.clientId === action.clientId && message.senderId === state.me.id && !message.id
            ? { ...message, status: "failed", error: action.error, canRepeat: action.canRepeat }
            : message,
        ),
      }));

    case "message": {
      const { message } = action;
      const next = changeThread(state, message.chatId, (thread) => ({ messages: mergeMessages(thread.messages, [message]) }));
      const changed = changeChat(next, message.chatId, (chat) => {
        if (chat.lastMessage && chat.lastMessage.id >= message.id) return {}; // Already counted
        return { lastMessage: message, unread: message.senderId === state.me.id ? chat.unread : chat.unread + 1 };
      });
      const typing = message.senderId === state.me.id ? state.typing : { ...state.typing, [message.chatId]: false };
      return { ...changed, chats: changed.chats && sortChats(changed.chats), typing };
    }

    case "read":
      return changeChat(state, action.chatId, (chat) => {
        if (action.userId !== state.me.id) {
          return chat.readByOther > action.messageId ? {} : { readByOther: action.messageId };
        }
        return chat.lastMessage && chat.lastMessage.id > action.messageId ? {} : { unread: 0 };
      });

    case "presence":
      return {
        ...state,
        chats: state.chats?.map((chat) => (chat.with.id === action.userId ? { ...chat, online: action.online } : chat)) ?? null,
      };
    case "typing":
      return { ...state, typing: { ...state.typing, [action.chatId]: action.typing } };

    default:
      throw new Error(`Unknown action: ${action.type}`);
  }
}
