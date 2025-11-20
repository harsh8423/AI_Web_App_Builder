import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema({
  role: {
    type: String,
    enum: ['user', 'assistant'],
    required: true,
  },
  content: {
    type: String,
    required: true,
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
});

const chatSchema = new mongoose.Schema({
  chatId: {
    type: String,
    required: true,
    unique: true,
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  webAppName: {
    type: String,
    default: 'Untitled App',
  },
  messages: [messageSchema],
  projectDirName: {
    type: String,
  },
  projectRelativePath: {
    type: String,
  },
  containerId: {
    type: String,
  },
  containerPort: {
    type: Number,
  },
  containerStatus: {
    type: String,
    enum: ['building', 'running', 'stopped', 'removed'],
    default: 'removed',
  },
  imageTag: {
    type: String,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

chatSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

export const Chat = mongoose.model('Chat', chatSchema);

