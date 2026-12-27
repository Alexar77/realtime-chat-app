import { useEffect, useRef } from "react";
import { useChat } from "../useChat.js";
import ChatList from "./ChatList.jsx";
import Conversation from "./Conversation.jsx";

export default function ChatPage({ me, onLogOut, onLoggedOut }) {
  const chat = useChat(me, onLoggedOut);
  const { state, problem } = chat;
  const drafts = useRef({}); // Text that was written but not sent, for each chat
  const open = state.chats?.find((one) => one.id === state.openId);
  const unread = state.chats?.reduce((sum, one) => sum + one.unread, 0) ?? 0;

  useEffect(() => {
    document.title = unread ? `(${unread}) Chat` : "Chat";
    return () => { document.title = "Chat"; };
  }, [unread]);

  const className = ["app", open && "has-open-chat", !state.connected && "disconnected"].filter(Boolean).join(" ");
  return (
    <div className={className}>
      <ChatList me={me} state={state} onOpen={chat.openChat} onStart={chat.startChat} onLogOut={onLogOut} />
      <main className="conversation">
        {!state.connected && state.chats && <p className="banner" role="status">No connection. Trying again…</p>}
        {state.connected && problem && <p className="banner" role="alert">{problem}</p>}
        {open ? (
          <Conversation
            key={open.id}
            me={me}
            chat={open}
            thread={state.threads[open.id]}
            typing={Boolean(state.typing[open.id])}
            connected={state.connected}
            drafts={drafts.current}
            onBack={chat.closeChat}
            onOlder={() => chat.loadOlder(open.id)}
            onSend={(text) => chat.send(open.id, text)}
            onSendAgain={(message) => chat.sendAgain(open.id, message)}
            onTyping={() => chat.typing(open.id)}
          />
        ) : (
          <p className="empty">Choose a chat, or search for someone to start one.</p>
        )}
      </main>
    </div>
  );
}
