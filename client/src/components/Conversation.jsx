import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { formatDay, formatTime, sameDay } from "../format.js";
import Avatar from "./Avatar.jsx";

const MAX_LENGTH = 2000;

export default function Conversation({ me, chat, thread, typing, connected, drafts, onBack, onOlder, onSend, onSendAgain, onTyping }) {
  const presence = chat.online ? "online" : "offline";
  return (
    <>
      <header>
        <button className="back" onClick={onBack} aria-label="Back to all chats">‹</button>
        <Avatar name={chat.with.username} online={chat.online} />
        <div>
          <h1>{chat.with.username}</h1>
          <p className="status">{connected ? (typing ? "typing…" : presence) : "…"}</p>
        </div>
      </header>
      {thread ? (
        <Messages me={me} chat={chat} thread={thread} onOlder={onOlder} onSendAgain={onSendAgain} />
      ) : (
        <div className="messages" aria-busy="true" />
      )}
      <Composer name={chat.with.username} ready={Boolean(thread)} drafts={drafts} chatId={chat.id} onSend={onSend} onTyping={onTyping} />
    </>
  );
}

function Messages({ me, chat, thread, onOlder, onSendAgain }) {
  const { messages, hasMore } = thread;
  const box = useRef(null);
  const atBottom = useRef(true);
  const before = useRef({ height: 0, firstKey: null, lastKey: null });
  const [loading, setLoading] = useState(false);

  // Keeps the reading position: at the bottom for new messages, in place when older ones load above
  useLayoutEffect(() => {
    const { height, firstKey, lastKey } = before.current;
    const [first, last] = [messages[0]?.clientId, messages.at(-1)?.clientId];
    const isOwnNew = last !== lastKey && messages.at(-1)?.senderId === me.id;
    if (atBottom.current || isOwnNew) box.current.scrollTop = box.current.scrollHeight;
    else if (first !== firstKey && last === lastKey) box.current.scrollTop += box.current.scrollHeight - height;
    before.current = { height: box.current.scrollHeight, firstKey: first, lastKey: last };
  }, [messages, me.id]);

  // On a phone the keyboard makes this box smaller. Stay at the last message
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      if (atBottom.current) box.current.scrollTop = box.current.scrollHeight;
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const onScroll = () => {
    const { scrollTop, scrollHeight, clientHeight } = box.current;
    atBottom.current = scrollHeight - scrollTop - clientHeight < 60;
  };
  const loadOlder = async () => {
    setLoading(true);
    await onOlder();
    setLoading(false);
  };

  const lastOwn = messages.findLast((message) => message.senderId === me.id && message.id);
  const dateOf = (message) => message?.createdAt ?? new Date(); // Not saved yet means now

  return (
    <div className="messages" ref={box} onScroll={onScroll} role="log" aria-label={`Messages with ${chat.with.username}`} tabIndex="0">
      {hasMore && <button className="older" disabled={loading} onClick={loadOlder}>{loading ? "Loading…" : "Show older messages"}</button>}
      {messages.length === 0 && <p className="empty">Say hello to {chat.with.username}.</p>}
      {messages.map((message, index) => {
        const own = message.senderId === me.id;
        const newDay = index === 0 || !sameDay(dateOf(messages[index - 1]), dateOf(message));
        return (
          <Fragment key={`${message.senderId}:${message.clientId}`}>
            {newDay && <p className="day">{formatDay(dateOf(message))}</p>}
            <div className={`message ${own ? "own" : "other"} ${message.status ?? ""}`}>
              <span className="hidden">{own ? "You" : chat.with.username}: </span>
              <p>{message.text}</p>
              <small>
                {message.status === "sending" && "Sending…"}
                {message.id && formatTime(message.createdAt)}
                {message === lastOwn && (chat.readByOther >= message.id ? " · Seen" : " · Sent")}
              </small>
            </div>
            {message.status === "failed" && (
              <p className="failed" role="alert">
                Not sent. {message.error}{" "}
                <button className="link" onClick={() => onSendAgain(message)}>Send again</button>
              </p>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

function Composer({ name, ready, drafts, chatId, onSend, onTyping }) {
  const [text, setText] = useState(drafts[chatId] ?? "");
  const input = useRef(null);

  const change = (value) => {
    drafts[chatId] = value;
    setText(value);
  };
  const submit = (event) => {
    event.preventDefault();
    if (!ready || !text.trim()) return;
    onSend(text.trim());
    change("");
    input.current.focus();
  };
  const onKeyDown = (event) => {
    // isComposing: Enter can also confirm a word, for example in Japanese
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  };

  return (
    <form className="composer" onSubmit={submit}>
      <textarea ref={input} rows="1" value={text} maxLength={MAX_LENGTH} onKeyDown={onKeyDown}
        onChange={(event) => { change(event.target.value); if (event.target.value.trim()) onTyping(); }}
        placeholder="Write a message" aria-label={`Message to ${name}`} />
      <button className="primary" disabled={!ready || !text.trim()}>Send</button>
    </form>
  );
}
