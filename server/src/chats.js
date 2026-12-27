import mongoose from "mongoose";
import { publicUser } from "./auth.js";
import { UserError } from "./errors.js";
import { Chat, Message, User, isDuplicate } from "./models.js";

const PAGE_SIZE = 50;
const MAX_LENGTH = 2000;
const FIRST_ID = new mongoose.Types.ObjectId("000000000000000000000000"); // Older than every message

const toId = (value) => {
  if (typeof value !== "string" || !/^[0-9a-f]{24}$/i.test(value)) throw new UserError(404, "Not found.");
  return new mongoose.Types.ObjectId(value);
};

const publicMessage = (message) => ({
  id: String(message._id),
  chatId: String(message.chat),
  senderId: String(message.sender),
  clientId: message.clientId,
  text: message.text,
  createdAt: message.createdAt,
});

export async function searchUsers(userId, search) {
  if (typeof search !== "string" || !search.trim()) return [];
  const start = search.trim().normalize("NFKC").toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const users = await User.find({ usernameKey: { $regex: `^${start}` }, _id: { $ne: userId } })
    .sort("usernameKey")
    .limit(10);
  return users.map(publicUser);
}

// Finds a chat only if this user takes part in it
export async function findOwnChat(chatId, userId) {
  const chat = await Chat.findOne({ _id: toId(chatId), members: userId });
  if (!chat) throw new UserError(404, "Not found.");
  return chat;
}

// The user's chats, newest message first, with the last message and the number of unread ones
export async function listChats(userId, onlyChatId) {
  const me = new mongoose.Types.ObjectId(userId);
  const rows = await Chat.aggregate([
    { $match: { members: me, ...(onlyChatId && { _id: onlyChatId }) } },
    {
      $lookup: {
        from: "messages",
        localField: "_id",
        foreignField: "chat",
        pipeline: [{ $sort: { _id: -1 } }, { $limit: 1 }],
        as: "last",
      },
    },
    {
      $lookup: {
        from: "messages",
        localField: "_id",
        foreignField: "chat",
        let: { read: { $ifNull: [`$lastRead.${userId}`, FIRST_ID] } },
        pipeline: [
          { $match: { $expr: { $and: [{ $gt: ["$_id", "$$read"] }, { $ne: ["$sender", me] }] } } },
          { $limit: 100 },
          { $count: "count" },
        ],
        as: "unread",
      },
    },
    { $lookup: { from: "users", localField: "members", foreignField: "_id", as: "people" } },
  ]);

  const newest = (row) => String(row.last[0]?._id ?? row._id);
  return rows
    .sort((a, b) => newest(b).localeCompare(newest(a)))
    .map((row) => {
      const other = row.people.find((person) => !person._id.equals(me));
      return {
        id: String(row._id),
        with: publicUser(other),
        lastMessage: row.last[0] ? publicMessage(row.last[0]) : null,
        unread: row.unread[0]?.count ?? 0,
        readByOther: row.lastRead?.[other._id] ? String(row.lastRead[other._id]) : null,
      };
    });
}

export async function openChat(userId, otherUserId) {
  const other = await User.findById(toId(otherUserId));
  if (!other) throw new UserError(404, "This user does not exist.");
  if (other._id.equals(userId)) throw new UserError(400, "You cannot start a chat with yourself.");

  // "Look for the chat, then create it" would make two chats when both people do it at the same
  // moment. Here the database decides: one creates the chat, and the other one gets the same chat.
  const members = [String(userId), String(other._id)].sort();
  const pair = members.join(":");
  let chat;
  try {
    chat = await Chat.findOneAndUpdate(
      { pair },
      { $setOnInsert: { pair, members } },
      { upsert: true, returnDocument: "after" },
    );
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    chat = await Chat.findOne({ pair });
  }
  return (await listChats(userId, chat._id))[0];
}

// One page of messages, oldest first. "before" asks for the page before that message
export async function listMessages(chat, before) {
  const filter = { chat: chat._id, ...(before !== undefined && { _id: { $lt: toId(before) } }) };
  const found = await Message.find(filter).sort({ _id: -1 }).limit(PAGE_SIZE + 1);
  return {
    messages: found.slice(0, PAGE_SIZE).reverse().map(publicMessage),
    hasMore: found.length > PAGE_SIZE,
  };
}

export async function sendMessage(chat, userId, { text, clientId } = {}) {
  if (typeof text !== "string" || !text.trim()) throw new UserError(400, "Write a message first.");
  if (text.length > MAX_LENGTH) throw new UserError(400, `A message can have up to ${MAX_LENGTH} characters.`);
  if (typeof clientId !== "string" || !/^[\w-]{8,64}$/.test(clientId)) throw new UserError(400, "Missing message id.");

  const key = { chat: chat._id, sender: userId, clientId };
  try {
    return { message: publicMessage(await Message.create({ ...key, text: text.trim() })), isNew: true };
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    // The first try was saved, but its answer got lost on the way. Give the saved message back
    return { message: publicMessage(await Message.findOne(key)), isNew: false };
  }
}

export async function markRead(chat, userId, messageId) {
  const message = await Message.findOne({ _id: toId(messageId), chat: chat._id });
  if (!message) throw new UserError(404, "Not found.");
  // $max only moves forward, so a slow request from another tab cannot make messages unread again
  await Chat.updateOne({ _id: chat._id }, { $max: { [`lastRead.${userId}`]: message._id } });
  return { chatId: String(chat._id), userId: String(userId), messageId: String(message._id) };
}
