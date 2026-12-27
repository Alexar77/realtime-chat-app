import { useEffect, useState } from "react";
import { api } from "../api.js";
import { formatShort } from "../format.js";
import Avatar from "./Avatar.jsx";

export default function ChatList({ me, state, onOpen, onStart, onLogOut }) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState(null); // null while searching
  const [error, setError] = useState(null);
  const text = search.trim();

  // Searches a moment after the last key. An answer to an older search is ignored
  useEffect(() => {
    setFound(null);
    setError(null);
    if (!text) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const users = await api.searchUsers(text);
        if (current) setFound(users);
      } catch (failure) {
        if (current) setError(failure.message);
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text]);

  const start = (user) => {
    setSearch("");
    onStart(user);
  };

  return (
    <aside className="chats">
      <header>
        <Avatar name={me.username} />
        <strong className="name">{me.username}</strong>
        <button className="link" onClick={onLogOut}>Log out</button>
      </header>
      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder="Search for someone" aria-label="Search for someone by username" />

      {text ? (
        <section aria-live="polite">
          {error && <p className="note" role="alert">{error}</p>}
          {found?.length === 0 && <p className="note">Nobody's name starts with “{text}”.</p>}
          <ul>
            {found?.map((user) => (
              <li key={user.id}>
                <button className="row" onClick={() => start(user)}>
                  <Avatar name={user.username} />
                  <span className="name">{user.username}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <nav aria-label="Chats">
          {state.chats?.length === 0 && <p className="note">No chats yet. Search for someone's username to say hello.</p>}
          <ul>
            {state.chats?.map((chat) => <ChatRow key={chat.id} me={me} chat={chat} open={chat.id === state.openId}
              typing={state.typing[chat.id]} onOpen={() => onOpen(chat)} />)}
          </ul>
        </nav>
      )}
    </aside>
  );
}

function ChatRow({ me, chat, open, typing, onOpen }) {
  const { lastMessage: last, unread } = chat;
  const preview = last ? `${last.senderId === me.id ? "You: " : ""}${last.text}` : "No messages yet";
  return (
    <li>
      <button className="row" aria-current={open || undefined} onClick={onOpen}>
        <Avatar name={chat.with.username} online={chat.online} />
        <span className="name">{chat.with.username}{chat.online && <span className="hidden"> (online)</span>}</span>
        {last && <time dateTime={last.createdAt}>{formatShort(last.createdAt)}</time>}
        <span className={typing ? "preview typing" : "preview"}>{typing ? "typing…" : preview}</span>
        {unread > 0 && <span className="badge">{unread > 99 ? "99+" : unread}<span className="hidden"> unread</span></span>}
      </button>
    </li>
  );
}
