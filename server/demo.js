// Runs the whole app with a temporary database, so nothing else has to be installed
import { MongoMemoryServer } from "mongodb-memory-server";
import { startServer } from "./src/app.js";
import { readConfig } from "./src/config.js";

const mongo = await MongoMemoryServer.create();
const server = await startServer({ ...readConfig(), mongoUri: mongo.getUri("chat") });
console.log(`Chat is running on http://localhost:${server.port} (everything is deleted when you stop it)`);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await server.close();
    await mongo.stop();
    process.exit(0);
  });
}
