# AI App Builder

A full-stack AI-powered web application generator that allows users to create complete Next.js web applications through conversational AI interactions. The platform features passwordless authentication, persistent chat history, automated code generation, Docker containerization, and real-time preview capabilities.

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Installation & Setup](#installation--setup)
- [Configuration](#configuration)
- [API Documentation](#api-documentation)
- [Project Structure](#project-structure)
- [Services & Workflows](#services--workflows)
- [Docker Integration](#docker-integration)
- [Development Workflow](#development-workflow)
- [Troubleshooting](#troubleshooting)

## Features

### Core Features
- **Passwordless Email Authentication** - Simple email-based login with verification codes (development mode prints codes to console)
- **Persistent Chat History** - All conversations are saved in MongoDB and accessible across sessions
- **AI-Powered Planning** - Converts app ideas into structured implementation plans using OpenAI GPT models
- **Automated Code Generation** - Generates complete, production-ready code files from plans
- **Project Management** - Each chat creates a unique project directory with full Next.js structure
- **Live Docker Preview** - Run generated apps in isolated Docker containers with hot reload
- **Code Editor Integration** - Browse and view generated code with Monaco Editor
- **File Explorer** - Navigate generated project structure visually
- **Incremental Editing** - Make follow-up changes to existing projects through natural language instructions

### Advanced Features
- **Container Lifecycle Management** - Start, stop, restart, and remove Docker containers
- **Port Allocation** - Automatic port assignment (3000-3100) for multiple concurrent apps
- **Container Status Tracking** - Real-time container state monitoring (building, running, stopped, removed)
- **Hot Reload Support** - Development mode with file watching for instant updates
- **Context-Aware Code Editing** - AI considers project structure and conversation history when making edits
- **File Structure Analysis** - Visual representation of generated project directories
- **JWT Authentication** - Secure token-based API access
- **CORS Protection** - Configurable origin restrictions

## Architecture

### System Overview
The application follows a three-tier architecture:

1. **Frontend (Next.js)** - User interface for chat interactions, project management, and live previews
2. **Backend (Express.js)** - RESTful API handling authentication, AI integration, project building, and Docker management
3. **Database (MongoDB)** - Persistent storage for users, chats, messages, and project metadata

### Data Flow

```
User Prompt → Backend API → OpenAI (Planning) → OpenAI (Code Generation) → Project Builder → File System
                                                                                    ↓
                                                                    Docker Service → Container → Live Preview
```

### Authentication Flow

```
Email → Verification Code (console in dev) → JWT Token → Protected Endpoints
```

## Tech Stack

### Backend
- **Runtime**: Node.js 18+
- **Framework**: Express.js 4.19+
- **Database**: MongoDB with Mongoose 8.3+
- **AI Integration**: OpenAI API (GPT-4o-mini default, configurable)
- **Containerization**: Docker with Dockerode 4.0+
- **Authentication**: JWT (jsonwebtoken 9.0+)
- **Port Management**: get-port 7.0+

### Frontend
- **Framework**: Next.js 14.2+ (Pages Router)
- **Language**: JavaScript (JSX), no TypeScript
- **Styling**: TailwindCSS 3.4+
- **Code Editor**: Monaco Editor (via @monaco-editor/react)
- **State Management**: React Hooks (useState, useEffect)
- **Storage**: LocalStorage for JWT tokens

### Infrastructure
- **Container Base**: Node.js 18 Alpine-based Docker image
- **Development Mode**: Volume mounts for hot reload
- **Build System**: Next.js standalone output mode

## Prerequisites

- **Node.js** 18 or higher
- **MongoDB** - Local instance or cloud connection string (MongoDB Atlas supported)
- **Docker** - Docker Desktop or Docker Engine for containerization
- **OpenAI API Key** - Valid API key with access to GPT models
- **npm** or **yarn** package manager

## Installation & Setup

### 1. Clone the Repository

```bash
git clone <repository-url>
cd lovable
```

### 2. Backend Setup

```bash
cd backend
npm install
```

Create a `.env` file in the `backend` directory:

```env
OPENAI_API_KEY=your_openai_api_key_here
MONGODB_URI=mongodb://localhost:27017/appbuilder
JWT_SECRET=your_secret_key_change_in_production
PORT=3001
ALLOWED_ORIGIN=http://localhost:3000
OPENAI_MODEL=gpt-4o-mini
NODE_ENV=development
```

**Environment Variables Explained:**
- `OPENAI_API_KEY` - Required. Your OpenAI API key for GPT access
- `MONGODB_URI` - Required. MongoDB connection string
- `JWT_SECRET` - Required. Secret key for JWT token signing (use a strong random string in production)
- `PORT` - Optional. Backend server port (default: 3001)
- `ALLOWED_ORIGIN` - Optional. CORS allowed origin (default: http://localhost:3000)
- `OPENAI_MODEL` - Optional. OpenAI model to use (default: gpt-4o-mini)
- `NODE_ENV` - Optional. Environment mode (development/production)

Start the backend server:

```bash
npm run start
# or
npm run dev
```

The backend will be available at `http://localhost:3001`

### 3. Frontend Setup

```bash
cd frontend
npm install
```

Optionally create `.env.local` in the `frontend` directory:

```env
NEXT_PUBLIC_BACKEND_URL=http://localhost:3001
```

Start the frontend development server:

```bash
npm run dev
```

The frontend will be available at `http://localhost:3000`

### 4. Docker Base Image Setup

Before running generated apps, build the base Docker image:

```bash
cd backend/client_init
docker build -f Dockerfile.dev -t nextjs-app:latest .
```

This creates a reusable base image for all generated applications. The image contains Node.js 18 and necessary build tools.

**Note**: This image is shared across all generated apps. Each app's code is mounted as a volume.

### 5. Verify Installation

1. Backend health check: `curl http://localhost:3001/health` should return `{"ok":true}`
2. Frontend: Navigate to `http://localhost:3000` and you should see the login page
3. Docker: Run `docker images | grep nextjs-app` to verify the base image exists

## Configuration

### MongoDB Setup

**Local MongoDB:**
```bash
# Install and start MongoDB (varies by OS)
# macOS: brew services start mongodb-community
# Linux: sudo systemctl start mongod
# Windows: Start MongoDB service

# Connection string:
MONGODB_URI=mongodb://localhost:27017/appbuilder
```

**MongoDB Atlas (Cloud):**
```
MONGODB_URI=mongodb+srv://username:password@cluster.mongodb.net/appbuilder?retryWrites=true&w=majority
```

### OpenAI Configuration

The system uses OpenAI's chat completions API. Supported models include:
- `gpt-4o-mini` (default, cost-effective)
- `gpt-4o`
- `gpt-4-turbo`
- `gpt-3.5-turbo`

Set via `OPENAI_MODEL` environment variable.

### CORS Configuration

Configure allowed origins in `backend/.env`:
```env
ALLOWED_ORIGIN=http://localhost:3000,https://yourdomain.com
```

## API Documentation

### Authentication Endpoints

#### `POST /api/auth/request-token`
Request a verification code for email-based login.

**Request:**
```json
{
  "email": "user@example.com"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Verification code sent (check console for dev)",
  "code": "123456"  // Only in development mode
}
```

**Note**: In development, verification codes are printed to the backend console. In production, implement email delivery.

#### `POST /api/auth/verify`
Verify code and receive JWT token.

**Request:**
```json
{
  "email": "user@example.com",
  "code": "123456"
}
```

**Response:**
```json
{
  "success": true,
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "user_id",
    "email": "user@example.com"
  }
}
```

### Chat Management Endpoints

All chat endpoints require JWT authentication via `Authorization: Bearer <token>` header.

#### `GET /api/chats`
Get all chats for the authenticated user.

**Response:**
```json
{
  "chats": [
    {
      "chatId": "uuid",
      "webAppName": "My App",
      "messages": [],
      "projectDirName": "client-uuid",
      "projectRelativePath": "generated/client-uuid",
      "containerStatus": "running",
      "containerPort": 3002,
      "createdAt": "2024-01-01T00:00:00.000Z",
      "updatedAt": "2024-01-01T00:00:00.000Z"
    }
  ]
}
```

#### `GET /api/chat/:chatId`
Get specific chat with full message history.

**Response:**
```json
{
  "chat": {
    "chatId": "uuid",
    "userId": {...},
    "webAppName": "My App",
    "messages": [
      {
        "role": "user",
        "content": "Build a todo app",
        "timestamp": "2024-01-01T00:00:00.000Z"
      },
      {
        "role": "assistant",
        "content": "...",
        "timestamp": "2024-01-01T00:00:00.000Z"
      }
    ],
    "projectDirName": "client-uuid",
    "projectRelativePath": "generated/client-uuid"
  }
}
```

#### `POST /api/chat/create`
Create a new chat with initial prompt.

**Request:**
```json
{
  "prompt": "Build a blog application with authentication"
}
```

**Response:**
```json
{
  "chatId": "uuid",
  "chat": {...}
}
```

#### `POST /api/chat/:chatId/message`
Add a message to an existing chat.

**Request:**
```json
{
  "role": "user",
  "content": "Add dark mode support"
}
```

**Response:**
```json
{
  "success": true
}
```

### AI Service Endpoints

#### `POST /api/plan`
Generate an implementation plan from a user prompt.

**Request:**
```json
{
  "prompt": "Build a todo app with categories",
  "chatId": "uuid"  // Optional
}
```

**Response:**
```json
{
  "result": "[{\"path\":\"pages/index.jsx\",\"details\":\"...\",\"ui_details\":\"...\",\"features\":\"...\",\"edit\":\"\"}]",
  "chatId": "uuid"
}
```

The plan is a JSON array of file specifications with implementation details.

#### `POST /api/codegen`
Generate code files from an implementation plan.

**Request:**
```json
{
  "plan": [...],  // Plan array from /api/plan
  "chatId": "uuid"  // Optional
}
```

**Response:**
```json
{
  "result": "[{\"path\":\"pages/index.jsx\",\"content\":\"import React...\"}]",
  "build": {
    "projectDirName": "client-uuid",
    "relativePath": "generated/client-uuid",
    "writtenCount": 5
  },
  "chatId": "uuid"
}
```

#### `POST /api/code/edit/:chatId`
Edit existing project code based on a follow-up instruction.

**Request:**
```json
{
  "instruction": "Add a delete button to each todo item"
}
```

**Response:**
```json
{
  "success": true,
  "plan": [...],
  "files": [...],
  "updated": {
    "fileCount": 2,
    "files": ["components/TodoItem.jsx", "pages/index.jsx"]
  },
  "chatId": "uuid"
}
```

This endpoint:
1. Analyzes the existing project structure
2. Considers conversation history
3. Generates a plan for changes
4. Produces updated code files
5. Updates the project files

### Code Display Endpoints

#### `GET /api/code/structure/:chatId`
Get the directory structure of a generated project.

**Response:**
```json
{
  "structure": [
    {
      "type": "directory",
      "name": "pages",
      "path": "pages",
      "children": [
        {
          "type": "file",
          "name": "index.jsx",
          "path": "pages/index.jsx"
        }
      ]
    }
  ]
}
```

#### `GET /api/code/file/:chatId?filePath=pages/index.jsx`
Get the content of a specific file.

**Response:**
```json
{
  "content": "import React from 'react';\n...",
  "path": "pages/index.jsx",
  "extension": "jsx",
  "size": 1234
}
```

#### `GET /api/code/default/:chatId`
Get the default file (usually `pages/index.jsx`) of a project.

**Response:**
```json
{
  "content": "...",
  "path": "pages/index.jsx",
  "extension": "jsx",
  "size": 1234
}
```

### Docker Management Endpoints

#### `POST /api/docker/run/:chatId`
Create and run a Docker container for a project.

**Response:**
```json
{
  "success": true,
  "containerId": "container_id",
  "port": 3002,
  "status": "running",
  "url": "http://localhost:3002"
}
```

**Behavior:**
- Allocates an available port (3000-3100)
- Creates container with project directory mounted as volume
- Starts container in development mode with hot reload
- Returns immediately; container builds in background

#### `POST /api/docker/start/:chatId`
Start an existing stopped container.

**Response:**
```json
{
  "success": true,
  "containerId": "container_id",
  "port": 3002,
  "status": "running",
  "url": "http://localhost:3002"
}
```

#### `POST /api/docker/stop/:chatId`
Stop a running container.

**Response:**
```json
{
  "success": true,
  "status": "stopped"
}
```

#### `POST /api/docker/restart/:chatId`
Restart a container (useful after code changes).

**Response:**
```json
{
  "success": true,
  "containerId": "container_id",
  "port": 3002,
  "status": "running",
  "url": "http://localhost:3002",
  "message": "Container rebuilt and restarted"
}
```

#### `POST /api/docker/remove/:chatId`
Remove a container (does not delete project files).

**Response:**
```json
{
  "success": true,
  "status": "removed"
}
```

#### `GET /api/docker/status/:chatId`
Get current container status.

**Response:**
```json
{
  "status": "running",  // building, running, stopped, removed
  "containerId": "container_id",
  "port": 3002,
  "url": "http://localhost:3002"
}
```

## Project Structure

```
lovable/
├── backend/
│   ├── client_init/              # Next.js boilerplate template
│   │   ├── Dockerfile            # Production Docker image
│   │   ├── Dockerfile.dev        # Development Docker image (used by system)
│   │   ├── pages/
│   │   │   ├── _app.jsx
│   │   │   └── index.jsx
│   │   ├── styles/
│   │   │   └── globals.css
│   │   ├── package.json
│   │   ├── next.config.js
│   │   └── tailwind.config.js
│   ├── generated/                # Generated projects (gitignored)
│   │   └── client-{chatId}/      # Each chat gets its own project
│   ├── src/
│   │   ├── config.js             # Configuration loader
│   │   ├── lib/
│   │   │   ├── mongoose.js       # Database connection
│   │   │   └── openai.js         # OpenAI client initialization
│   │   ├── middleware/
│   │   │   └── auth.js           # JWT authentication middleware
│   │   ├── models/
│   │   │   ├── User.js           # User schema
│   │   │   └── Chat.js           # Chat schema with messages
│   │   ├── routes/
│   │   │   ├── index.js          # Main chat and AI routes
│   │   │   ├── auth.js           # Authentication routes
│   │   │   ├── docker.js         # Docker management routes
│   │   │   └── code.js           # Code display and edit routes
│   │   ├── services/
│   │   │   ├── authService.js    # User authentication logic
│   │   │   ├── chatService.js    # Chat CRUD operations
│   │   │   ├── planService.js    # AI planning generation
│   │   │   ├── codeService.js    # AI code generation
│   │   │   ├── codeEditService.js # AI code editing
│   │   │   ├── codeDisplayService.js # File structure and content reading
│   │   │   ├── dockerService.js  # Docker container management
│   │   │   ├── projectBuilder.js # Project directory creation
│   │   │   └── portAllocation.js  # Port management
│   │   └── utils/
│   │       ├── boilerplate.js    # Boilerplate file listing
│   │       └── fsUtils.js        # File system utilities
│   ├── server.js                 # Express app entry point
│   ├── package.json
│   └── .env                      # Environment variables
├── frontend/
│   ├── components/
│   │   └── FileExplorer.jsx      # File tree component
│   ├── lib/
│   │   └── auth.js               # Auth helpers (token management)
│   ├── pages/
│   │   ├── _app.jsx              # Next.js app wrapper
│   │   ├── index.jsx             # Home page (chat list)
│   │   ├── login.jsx             # Login page
│   │   └── chat/
│   │       └── [chatId].jsx      # Chat interface page
│   ├── styles/
│   │   └── globals.css           # Global styles with Tailwind
│   ├── package.json
│   ├── next.config.js
│   ├── tailwind.config.js
│   └── .env.local                # Optional frontend env vars
└── README.md
```

## Services & Workflows

### Planning Workflow (`planService.js`)

1. Receives user prompt
2. Loads boilerplate file structure
3. Sends to OpenAI with system prompt for architecture planning
4. Returns JSON array of file specifications:
   - `path`: File path
   - `details`: Implementation instructions
   - `ui_details`: UI/UX description
   - `features`: Feature list
   - `edit`: Edit flag

### Code Generation Workflow (`codeService.js`)

1. Receives plan array
2. Sends to OpenAI with system prompt for code generation
3. Returns JSON array of file contents:
   - `path`: File path
   - `content`: Complete file code

### Project Building Workflow (`projectBuilder.js`)

1. Clones `client_init` boilerplate to `generated/client-{chatId}/`
2. Overwrites/creates files from code generation
3. Preserves Docker configuration files
4. Returns project metadata

### Code Editing Workflow (`codeEditService.js`)

1. Loads recent conversation messages (last 10)
2. Reads existing project file structure
3. Optionally loads key file contents for context
4. Generates edit plan based on user instruction
5. Generates updated code files (full file contents, not diffs)
6. Updates project files

### Docker Container Workflow (`dockerService.js`)

1. **Creation**: Creates container with project directory mounted as volume
2. **Port Allocation**: Assigns available port from 3000-3100 range
3. **Startup**: Runs `npm install` (if needed) then `npm run dev`
4. **Hot Reload**: File changes in mounted volume trigger automatic rebuild
5. **Status Tracking**: Maintains container state in database

## Docker Integration

### Base Image

The system uses a shared base Docker image (`nextjs-app:latest`) built from `backend/client_init/Dockerfile.dev`. This image:

- Contains Node.js 18
- Includes npm and build tools
- Configured for development mode
- Supports file watching with polling (for Docker volume mounts)

### Container Architecture

- **One Image, Multiple Containers**: All apps share the same base image
- **Volume Mounts**: Each app's code is mounted from the host filesystem
- **Isolated Ports**: Each container runs on a unique port
- **Development Mode**: Containers run `npm run dev` for hot reloading
- **Auto-install**: Dependencies are installed on first run if `node_modules` is missing

### Container Lifecycle

1. **Building** - Container is being created/started
2. **Running** - Container is active and serving the app
3. **Stopped** - Container exists but is not running
4. **Removed** - Container has been deleted (project files remain)

### Port Management

- Ports are allocated dynamically from the 3000-3100 range
- The `portAllocation.js` service uses `get-port` to find available ports
- Each chat/project gets a unique port that persists while the container exists

## Development Workflow

### Creating a New App

1. **Login**: Enter email, receive code (check console in dev), verify
2. **Create Chat**: Enter app idea prompt on homepage
3. **Auto-Processing**: System automatically:
   - Generates implementation plan
   - Generates code files
   - Builds project directory
4. **Run App**: Click "Run App" to start Docker container
5. **Preview**: View live app in preview panel

### Making Changes to an App

1. **Send Message**: Type instruction like "Add a dark mode toggle"
2. **AI Processing**: System:
   - Analyzes existing codebase
   - Considers conversation history
   - Generates edit plan
   - Produces updated files
3. **Auto-Update**: Files are updated in project directory
4. **Hot Reload**: If container is running, changes are reflected automatically

### Viewing Code

1. **Code Tab**: Click "Code" tab in chat interface
2. **File Explorer**: Browse project structure in left sidebar
3. **Monaco Editor**: View file contents with syntax highlighting
4. **Auto-Select**: Default file (`pages/index.jsx`) loads automatically

### Managing Containers

- **Run**: Creates and starts container (first time)
- **Start**: Resumes stopped container
- **Stop**: Pauses running container
- **Restart**: Rebuilds and restarts (useful after major changes)
- **Remove**: Deletes container (project files remain)

