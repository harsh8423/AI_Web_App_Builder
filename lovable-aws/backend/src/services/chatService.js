import crypto from 'crypto';
import { Chat } from '../models/Chat.js';

export function generateChatId() {
  return crypto.randomBytes(16).toString('hex');
}

export async function createChat(userId, initialPrompt) {
  const chatId = generateChatId();
  const chat = new Chat({
    chatId,
    userId,
    messages: [{
      role: 'user',
      content: initialPrompt,
    }],
  });
  await chat.save();
  return chat;
}

export async function getChatById(chatId) {
  return Chat.findOne({ chatId }).populate('userId', 'email');
}

export async function getUserChats(userId) {
  return Chat.find({ userId })
    .sort({ updatedAt: -1 })
    .select('chatId webAppName createdAt updatedAt messages')
    .limit(50);
}

export async function addMessageToChat(chatId, role, content) {
  const chat = await Chat.findOne({ chatId });
  if (!chat) throw new Error('Chat not found');
  chat.messages.push({ role, content });
  chat.updatedAt = new Date();
  await chat.save();
  return chat;
}

export async function updateChatProject(chatId, projectDirName, projectRelativePath, webAppName) {
  const chat = await Chat.findOne({ chatId });
  if (!chat) throw new Error('Chat not found');
  chat.projectDirName = projectDirName;
  chat.projectRelativePath = projectRelativePath;
  if (webAppName) chat.webAppName = webAppName;
  await chat.save();
  return chat;
}

export async function updateChatContainerInfo(chatId, containerInfo) {
  const chat = await Chat.findOne({ chatId });
  if (!chat) throw new Error('Chat not found');
  if (containerInfo.containerId !== undefined) chat.containerId = containerInfo.containerId;
  if (containerInfo.containerPort !== undefined) chat.containerPort = containerInfo.containerPort;
  if (containerInfo.containerStatus !== undefined) chat.containerStatus = containerInfo.containerStatus;
  if (containerInfo.imageTag !== undefined) chat.imageTag = containerInfo.imageTag;
  await chat.save();
  return chat;
}

