import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = "http://localhost:3000";

export default defineConfig({
  plugins: [react()],
  // While developing, the page runs on its own address and passes these on to the chat server
  server: { proxy: { "/api": server, "/socket.io": { target: server, ws: true } } },
});
