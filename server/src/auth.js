import bcrypt from "bcryptjs";
import { parse } from "cookie";
import jwt from "jsonwebtoken";
import { UserError } from "./errors.js";
import { User, isDuplicate } from "./models.js";

const COOKIE = "session";
const WEEK_IN_SECONDS = 7 * 24 * 60 * 60;
const USERNAME = /^[\p{L}\p{N}_.-]{3,20}$/u;

const toKey = (username) => username.normalize("NFKC").toLowerCase();
export const publicUser = (user) => ({ id: String(user._id), username: user.username });

// Compared when the user does not exist, so both cases take the same time
const unusedHash = bcrypt.hash("no user has this password", 10);

function checkInput({ username, password } = {}) {
  // Text only: an object here could change the meaning of a database query
  if (typeof username !== "string" || typeof password !== "string") {
    throw new UserError(400, "Fill in a username and a password.");
  }
  return { username: username.trim().normalize("NFKC"), password };
}

export async function register(body) {
  const { username, password } = checkInput(body);
  if (!USERNAME.test(username)) {
    throw new UserError(400, "The username needs 3 to 20 letters, numbers, dots, dashes or underscores.");
  }
  // bcrypt reads only the first 72 bytes of a password
  if (password.length < 8 || Buffer.byteLength(password) > 72) {
    throw new UserError(400, "The password needs at least 8 characters, and at most 72.");
  }
  try {
    return await User.create({
      username,
      usernameKey: toKey(username),
      passwordHash: await bcrypt.hash(password, 10),
    });
  } catch (error) {
    if (isDuplicate(error)) throw new UserError(409, "This username is taken.");
    throw error;
  }
}

export async function login(body) {
  const { username, password } = checkInput(body);
  const user = await User.findOne({ usernameKey: toKey(username) }).select("+passwordHash");
  const matches = await bcrypt.compare(password, user?.passwordHash ?? (await unusedHash));
  if (!user || !matches) throw new UserError(401, "Wrong username or password.");
  return user;
}

export function createSessions({ jwtSecret, secureCookies }) {
  // The page's scripts cannot read this cookie, and other websites cannot make the browser send it
  const options = { httpOnly: true, sameSite: "strict", secure: secureCookies, path: "/" };

  return {
    start(res, user) {
      const token = jwt.sign({}, jwtSecret, { subject: String(user._id), expiresIn: WEEK_IN_SECONDS });
      res.cookie(COOKIE, token, { ...options, maxAge: WEEK_IN_SECONDS * 1000 });
    },
    end(res) {
      res.clearCookie(COOKIE, options);
    },
    // Used for normal requests and for the live connection. Returns null without a valid login
    read(request) {
      try {
        const token = parse(request.headers.cookie ?? "")[COOKIE];
        const { sub, exp } = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
        return { userId: sub, expiresAt: exp * 1000 };
      } catch {
        return null;
      }
    },
  };
}
