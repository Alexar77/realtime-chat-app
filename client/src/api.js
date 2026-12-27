export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status; // 0 means that no answer came back
  }
}

async function request(method, path, body) {
  let response, data;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    data = response.status === 204 ? null : await response.json();
  } catch {
    throw new ApiError("No connection to the server.");
  }
  if (!response.ok) throw new ApiError(data?.message ?? "Something went wrong. Try again.", response.status);
  return data;
}

export const api = {
  me: () => request("GET", "/me"),
  register: (username, password) => request("POST", "/register", { username, password }),
  login: (username, password) => request("POST", "/login", { username, password }),
  logout: () => request("POST", "/logout"),
  searchUsers: (search) => request("GET", `/users?search=${encodeURIComponent(search)}`),
  chats: () => request("GET", "/chats"),
  openChat: (userId) => request("POST", "/chats", { userId }),
  messages: (chatId, before) => request("GET", `/chats/${chatId}/messages${before ? `?before=${before}` : ""}`),
  send: (chatId, clientId, text) => request("POST", `/chats/${chatId}/messages`, { clientId, text }),
  markRead: (chatId, messageId) => request("POST", `/chats/${chatId}/read`, { messageId }),
};
