# Real-time chat

[![Tests](https://github.com/Alexar77/realtime-chat-app/actions/workflows/tests.yml/badge.svg)](https://github.com/Alexar77/realtime-chat-app/actions/workflows/tests.yml)

A web app where two people chat live. Search for a username, write, and the message appears on the other side at once.

![A chat between two people, with unread messages from two others](docs/chat.png)

I made the first version in 2024 to learn how a page, a server and a database fit together. In December 2026 I rewrote it, this time with care for what happens when the connection drops or two things happen at the same moment.

## What it does

- Live messages, with "Sent" and "Seen"
- Who is online, who is typing, and how many messages are unread
- Several tabs or devices at once, all up to date
- Writing without a connection: the message waits and is sent when the connection is back
- Long chats load page by page
- Works on a phone, in dark mode and with a keyboard only

![Dark mode and a phone](docs/dark-and-phone.png)

## Run it

With Docker:

```bash
docker compose up --build
```

Or with Node.js 22.12 or newer, and no database to install:

```bash
npm install
npm run demo
```

Then open <http://localhost:3000>. To chat with yourself, open a private window and make a second account. The demo deletes everything when it stops, Docker keeps it.

## The interesting part: things that happen at the same time

| What can go wrong | What stops it |
|---|---|
| Two people open a chat with each other at the same moment, and get two different chats | Each pair of people has one key, and the database allows it only once. "Look for the chat, then create it" is not safe: with 40 requests at once it made 38 chats. |
| A message is saved but the answer gets lost, so the browser sends it again | The browser gives each message an id. The server saves an id once, and the second time it returns the saved message. |
| Quick messages arrive in the wrong order | The page sends them one at a time. |
| The same message comes back as an answer and as a live event | The page joins them by id. |
| A slow request from another tab marks old messages as the last ones read | The "read" mark can only move forward. |
| After a long time offline, messages are missing in the middle of the chat | The page notices the hole and loads that part again. |

## How it is built

```mermaid
flowchart LR
    B[Browser<br>React] -- "requests: log in, send, load" --> S[Server<br>Node.js, Express]
    S -- "live: messages, typing, online" --> B
    S --> M[(MongoDB)]
```

Messages are sent with normal requests, because those have a clear answer: saved or not. Socket.IO carries only the news from the server, and "typing".

| File | What is in it |
|---|---|
| `server/src/app.js` | The addresses the page can call |
| `server/src/chats.js` | Chats and messages, and the rules of the table above |
| `server/src/live.js` | The live connection |
| `server/src/auth.js` | Accounts and login |
| `client/src/store.js` | Every change of the data on the page, without React, so it is easy to test |
| `client/src/useChat.js` | Connects that data with the server |

**Safety:** passwords are hashed with bcrypt. The login is in a cookie that scripts cannot read and other websites cannot use. People can open only their own chats, and after 20 wrong passwords, the next tries have to wait up to 15 minutes.

## Tests

```bash
npm test            # server and page logic
npm run build
npm run test:e2e    # two people in two Chrome windows (needs Chrome)
```

GitHub runs them after every change, also against the Docker and the Kubernetes version. I also broke the important rules on purpose, to check that the tests notice.

## Kubernetes

```bash
docker build -t realtime-chat:local .
kubectl create secret generic chat --from-literal=jwt-secret="$(openssl rand -hex 32)"
kubectl apply -f k8s/
kubectl port-forward service/chat 3000:80
```

The image must be available inside your cluster, for example with `kind load docker-image realtime-chat:local`.

## What is missing

- It runs as **one copy** of the server. More copies need a shared adapter for Socket.IO, for example with Redis.
- Messages are not encrypted from end to end: whoever runs the server can read them.
- For the internet it needs HTTPS in front, with `SECURE_COOKIES=true` and `TRUST_PROXY=1`, and a password for MongoDB.
- No groups, pictures or password reset.

## Author

Alex Aratos
