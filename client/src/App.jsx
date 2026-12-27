import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import ChatPage from "./components/ChatPage.jsx";
import LoginPage from "./components/LoginPage.jsx";

export default function App() {
  const [me, setMe] = useState(undefined); // undefined: not known yet, null: logged out
  const [problem, setProblem] = useState(null);

  const checkLogin = useCallback(async () => {
    setProblem(null);
    try {
      setMe(await api.me());
    } catch (error) {
      if (error.status === 401) setMe(null);
      else setProblem(error.message);
    }
  }, []);

  useEffect(() => {
    checkLogin();
  }, [checkLogin]);

  const loggedOut = useCallback(() => setMe(null), []);

  // Logging out in one tab logs out the other tabs too
  const otherTabs = useRef(null);
  useEffect(() => {
    const channel = new BroadcastChannel("logout");
    channel.onmessage = loggedOut;
    otherTabs.current = channel;
    return () => channel.close();
  }, [loggedOut]);

  const logOut = async () => {
    try {
      await api.logout();
      setMe(null);
      otherTabs.current.postMessage("logout");
    } catch (error) {
      window.alert(error.message); // Still logged in, so do not pretend otherwise
    }
  };

  if (problem) {
    return (
      <main className="center">
        <p role="alert">{problem}</p>
        <button className="primary" onClick={checkLogin}>Try again</button>
      </main>
    );
  }
  if (me === undefined) return <main className="center" aria-busy="true" />;
  if (me === null) return <LoginPage onLogin={setMe} />;
  return <ChatPage key={me.id} me={me} onLogOut={logOut} onLoggedOut={loggedOut} />;
}
