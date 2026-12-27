import mongoose from "mongoose";

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

const userSchema = new Schema({
  username: { type: String, required: true },
  // The same name in small letters, so "Anna" and "anna" cannot be two people
  usernameKey: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
});

const chatSchema = new Schema({
  // Both user ids in a fixed order. Being unique, it allows one chat per pair of people
  pair: { type: String, required: true, unique: true },
  members: { type: [ObjectId], required: true, index: true },
  // For each member, the last message they have read: { userId: messageId }
  lastRead: { type: Map, of: ObjectId, default: {} },
});

const messageSchema = new Schema({
  chat: { type: ObjectId, required: true },
  sender: { type: ObjectId, required: true },
  clientId: { type: String, required: true },
  text: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});
messageSchema.index({ chat: 1, _id: -1 });
// The browser gives every message an id. If it sends the same message again, this stops the copy
messageSchema.index({ chat: 1, sender: 1, clientId: 1 }, { unique: true });

export const User = mongoose.model("User", userSchema);
export const Chat = mongoose.model("Chat", chatSchema);
export const Message = mongoose.model("Message", messageSchema);

export const isDuplicate = (error) => error?.code === 11000;
