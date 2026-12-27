import { randomBytes } from "node:crypto";

export function readConfig(env = process.env) {
  let jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    jwtSecret = randomBytes(32).toString("hex");
    console.warn("JWT_SECRET is not set. Using a random one, so everyone is logged out when the server restarts.");
  }

  return {
    port: Number(env.PORT ?? 3000),
    mongoUri: env.MONGO_URI ?? "mongodb://localhost:27017/chat",
    jwtSecret,
    secureCookies: env.SECURE_COOKIES === "true", // Set it to true behind HTTPS
    trustProxy: Number(env.TRUST_PROXY ?? 0), // How many proxies stand in front of the server
    loginLimit: Number(env.LOGIN_LIMIT ?? 20), // Failed logins per address, every 15 minutes
  };
}
