import { startServer } from "./app.js";
import { readConfig } from "./config.js";

const server = await startServer(readConfig());
console.log(`Chat is running on http://localhost:${server.port}`);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
