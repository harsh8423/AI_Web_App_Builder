# 🚀 AI App Builder

> **A full-stack AI-powered web application generator** that allows users to create complete Next.js applications through conversational AI interactions. Describe your app idea in plain English, and the platform plans, codes, and runs it — live — inside an isolated container or Kubernetes pod.

---

## 📋 Table of Contents

- [Overview](#overview)
- [Deployment Variants](#deployment-variants)
- [Features](#features)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [AI Workflow](#ai-workflow)
- [Services Reference](#services-reference)
- [Database Models](#database-models)
- [API Documentation](#api-documentation)
- [Configuration](#configuration)
- [Installation & Setup](#installation--setup)
  - [lovable-docker (Local)](#lovable-docker--local-docker)
  - [lovable-aws (AWS + Orchestrator)](#lovable-aws--aws-orchestrator)
  - [lovable-minikube (Kubernetes)](#lovable-minikube--kubernetes--s3)
- [Frontend Pages](#frontend-pages)
- [Development Workflow](#development-workflow)
- [Troubleshooting](#troubleshooting)

---

## Overview

AI App Builder is a multi-variant SaaS platform that pairs an OpenAI-powered backend with a Next.js frontend to generate, run, and live-preview complete web applications from user prompts. The platform:

1. **Plans** – Converts a natural-language app description into a structured, file-level implementation plan using GPT.
2. **Generates Code** – Turns the plan into complete, production-grade Next.js + TailwindCSS source files.
3. **Builds** – Scaffolds a full Next.js project directory from a shared boilerplate template.
4. **Runs** – Launches the generated app inside an isolated container (Docker) or Kubernetes pod.
5. **Preview** – Streams the live app inside an iframe within the chat interface.
6. **Edits** – Accepts follow-up instructions to iteratively modify the running app with full context awareness.

---

## Deployment Variants

The repository contains **three deployment strategies**, each suited to a different scale of infrastructure:

| Variant | Directory | Container Runtime | File Storage | Session Tracking | Suitable For |
|---|---|---|---|---|---|
| **lovable-docker** | `lovable-docker/` | Docker (Dockerode) | Local filesystem | Stateless | Local development, single server |
| **lovable-aws** | `lovable-aws/` | Docker via Orchestrator | Local (orchestrator) | HTTP sessions | Multi-tenant, AWS hosted |
| **lovable-minikube** | `lovable-minikube/` | Kubernetes (k8s API) | AWS S3 + local | WebSocket sessions | Production Kubernetes / Minikube |

> All three variants share the **same backend API surface**, same frontend, and same AI pipeline. Only the container runtime and file storage layer differ.

---

## Features

### Core Features
- **Passwordless Email Authentication** — Email + 6-digit OTP login. In development mode, the OTP is printed to the backend console.
- **JWT-secured API** — All chat/AI/code endpoints require a Bearer token.
- **Persistent Chat History** — Every conversation and generated file is stored in MongoDB.
- **AI Planning** — Converts app ideas into structured file-level specs using OpenAI GPT models.
- **AI Code Generation** — Generates complete, runnable Next.js JSX files from specs.
- **AI Code Editing** — Follow-up instructions regenerate only the affected files with full conversation and project context.
- **One-Click App Launch** — Runs generated apps in isolated containers with automatic port allocation.
- **Live Preview** — Embedded iframe preview updates in real-time via hot-reload.
- **Monaco Editor** — In-browser syntax-highlighted code viewer for all generated files.
- **File Explorer** — Visual tree navigation of the generated project structure.

### Advanced Features (Variant-Dependent)
- **[Docker]** Dockerode container lifecycle management — create, start, stop, restart, remove.
- **[Docker]** Dynamic port allocation in the range `3000–3100`.
- **[AWS]** Separate Orchestrator microservice for container and file management.
- **[Minikube]** Kubernetes Deployments, Services, and Ingress per chat session.
- **[Minikube]** S3-backed project file storage with init-container download at pod startup.
- **[Minikube]** WebSocket-based session manager with 30-second reconnection window.
- **[Minikube]** Port-forward management for local Kubernetes development.
- **[Minikube]** Chokidar file watcher for real-time project structure sync over WebSocket.
- **[Minikube]** Prometheus-compatible metrics exporter for Kubernetes HPA.
- **[Minikube]** Graceful session teardown — auto-deletes K8s resources on disconnect timeout.

---

## Architecture

### lovable-docker — Two-Service Architecture

```
┌────────────────────────────────────────────┐
│                  Browser                   │
│          Next.js Frontend (:3000)          │
└──────────────────┬─────────────────────────┘
                   │ REST (JWT)
┌──────────────────▼─────────────────────────┐
│          Express.js Backend (:3001)        │
│  ┌──────────┐ ┌──────────┐ ┌────────────┐ │
│  │   Auth   │ │  AI/Chat │ │   Docker   │ │
│  │  Routes  │ │  Routes  │ │   Routes   │ │
│  └──────────┘ └──────────┘ └────────────┘ │
│  ┌─────────┐ ┌───────────┐ ┌───────────┐  │
│  │ MongoDB │ │  OpenAI   │ │ Dockerode │  │
│  └─────────┘ └───────────┘ └───────────┘  │
└────────────────────────────────────────────┘
         ↓ Volume-mounted App Code
┌──────────────────────────────────────────┐
│   Docker Container: nextjs-app:latest    │
│   (npm run dev, hot-reload on port X)    │
└──────────────────────────────────────────┘
```

### lovable-aws — Three-Service Architecture

```
Browser → Frontend (:3000)
              │
              ▼ REST (JWT)
         Backend (:3001)  ←── MongoDB, OpenAI
              │
              ▼ HTTP (OrchestratorClient)
       Orchestrator (:3002)
              │
              ├── /api/session/start|stop
              ├── /api/files/write
              └── /api/files/edit
                       │
                  Docker Container
```

### lovable-minikube — Kubernetes Architecture

```
Browser → Frontend (:3000)
              │
              ▼ REST (JWT)
         Backend (:3001) ←── MongoDB, OpenAI
              │
              ▼ HTTP / WebSocket
       Orchestrator (:3002)
              │
    ┌─────────┴──────────┐
    │                    │
    ▼                    ▼
 S3 Bucket          Kubernetes API
(file storage)   (Deployments, Services, Ingress)
                         │
               ┌─────────┴────────────┐
               │  Pod: app-{chatId}   │
               │  ┌────────────────┐  │
               │  │  Init: S3 sync │  │
               │  └───────┬────────┘  │
               │  ┌───────▼────────┐  │
               │  │ Next.js :3000  │  │
               │  └────────────────┘  │
               └──────────────────────┘
                  ↑ kubectl exec (file sync)
                  ↑ Port-forward (local access)
```

### Data Flow (All Variants)

```
User Prompt
    │
    ▼
POST /api/plan  ──►  OpenAI (GPT-4o-mini)  ──►  File-level Plan JSON
                                                          │
    ▼                                                     │
POST /api/codegen  ◄──────────────────────────────────────┘
    │
    ▼
OpenAI (Code Generation)  ──►  Array of { path, content }
    │
    ▼
projectBuilder.js  ──►  Clones boilerplate + writes files to disk
    │
    ▼
[Docker] DockerService.createAndRun()  ──►  Container + port
[AWS]    OrchestratorClient.writeFiles()  ──►  Orchestrator → Container
[K8s]    KubernetesService.createAndRun()  ──►  Deployment + Service + Ingress
    │
    ▼
Live Preview URL returned to frontend
```

---

## Tech Stack

### Backend (All Variants)
| Layer | Technology |
|---|---|
| Runtime | Node.js 18+ |
| Framework | Express.js 4.19+ |
| Database | MongoDB + Mongoose 8.3+ |
| AI | OpenAI API (`gpt-4o-mini` default, configurable) |
| Auth | JWT (`jsonwebtoken` 9.0+) |
| Config | `dotenv` |

### Frontend (All Variants)
| Layer | Technology |
|---|---|
| Framework | Next.js 14.2+ (Pages Router) |
| Language | JavaScript / JSX (no TypeScript) |
| Styling | TailwindCSS 3.4+ |
| Code Editor | Monaco Editor (`@monaco-editor/react`) |
| State | React Hooks (`useState`, `useEffect`) |
| Auth storage | `localStorage` (JWT token) |

### Container Runtimes
| Variant | Technology |
|---|---|
| lovable-docker | Dockerode 4.0+ |
| lovable-aws | Docker via HTTP orchestrator |
| lovable-minikube | `@kubernetes/client-node`, `kubectl exec`, port-forward |

### lovable-minikube Additional Stack
| Component | Technology |
|---|---|
| Cloud Storage | AWS S3 (`@aws-sdk/client-s3`) |
| File Watching | Chokidar |
| WebSocket | `ws` library |
| Metrics | Custom metrics exporter (HPA-ready) |

---

## Project Structure

```
AI Web App Builder/
├── lovable-docker/                   # Variant 1: Local Docker
│   ├── backend/
│   │   ├── client_init/              # Next.js boilerplate template
│   │   │   ├── Dockerfile            # Production image
│   │   │   ├── Dockerfile.dev        # Dev image (base for all generated apps)
│   │   │   ├── pages/
│   │   │   │   ├── _app.jsx
│   │   │   │   └── index.jsx
│   │   │   ├── styles/globals.css
│   │   │   ├── package.json
│   │   │   ├── next.config.js
│   │   │   └── tailwind.config.js
│   │   ├── generated/                # Generated project dirs (gitignored)
│   │   │   └── client-{chatId}/      # One directory per chat
│   │   ├── src/
│   │   │   ├── config.js             # Central config loader
│   │   │   ├── lib/
│   │   │   │   ├── mongoose.js       # DB connection
│   │   │   │   └── openai.js         # OpenAI client
│   │   │   ├── middleware/
│   │   │   │   └── auth.js           # JWT verification middleware
│   │   │   ├── models/
│   │   │   │   ├── User.js           # User schema (email, verificationCode)
│   │   │   │   └── Chat.js           # Chat + messages + container metadata
│   │   │   ├── routes/
│   │   │   │   ├── auth.js           # POST /api/auth/request-token, /verify
│   │   │   │   ├── index.js          # GET|POST /api/chats, /api/plan, /api/codegen
│   │   │   │   ├── docker.js         # POST /api/docker/run|start|stop|restart|remove
│   │   │   │   └── code.js           # GET /api/code/structure|file|default; POST /api/code/edit
│   │   │   ├── services/
│   │   │   │   ├── authService.js    # OTP generation, User upsert, JWT signing
│   │   │   │   ├── chatService.js    # Chat CRUD (create, find, addMessage)
│   │   │   │   ├── planService.js    # AI planning via OpenAI
│   │   │   │   ├── codeService.js    # AI code generation via OpenAI
│   │   │   │   ├── codeEditService.js# Context-aware AI code editing
│   │   │   │   ├── codeDisplayService.js # File tree + file content reading
│   │   │   │   ├── dockerService.js  # Dockerode container management
│   │   │   │   ├── projectBuilder.js # Boilerplate cloning + file writing
│   │   │   │   └── portAllocation.js # Dynamic port finder (3000–3100)
│   │   │   └── utils/
│   │   │       ├── boilerplate.js    # Lists boilerplate file paths/contents
│   │   │       └── fsUtils.js        # File I/O helpers
│   │   ├── server.js                 # Express app entry point
│   │   ├── package.json
│   │   └── .env
│   ├── frontend/
│   │   ├── components/
│   │   │   └── FileExplorer.jsx      # Recursive file tree component
│   │   ├── lib/
│   │   │   └── auth.js               # getToken, setToken, getAuthHeaders helpers
│   │   ├── pages/
│   │   │   ├── _app.jsx              # Global styles + page wrapper
│   │   │   ├── index.jsx             # Dashboard: chat list + new app form
│   │   │   ├── login.jsx             # Email OTP login page
│   │   │   └── chat/[chatId].jsx     # Full chat+preview+editor interface
│   │   ├── styles/globals.css
│   │   ├── package.json
│   │   └── next.config.js
│   └── README.md
│
├── lovable-aws/                      # Variant 2: AWS + HTTP Orchestrator
│   ├── backend/
│   │   └── src/
│   │       ├── config.js             # Adds orchestratorUrl to config
│   │       ├── services/
│   │       │   ├── orchestratorClient.js  # HTTP client: startSession, stopSession, writeFiles, editFiles
│   │       │   ├── codeEditService.js     # Calls OrchestratorClient.editFiles()
│   │       │   └── codeService.js         # Calls OrchestratorClient.writeFiles()
│   │       └── routes/
│   │           └── orchestrator.js        # Proxy routes to orchestrator service
│   └── frontend/                     # Same as lovable-docker
│
└── lovable-minikube/                 # Variant 3: Kubernetes + S3
    ├── backend/                      # Similar to lovable-aws backend
    └── orchestrator/
        ├── src/
        │   ├── config.js             # Port, S3, Kubernetes, namespace config
        │   ├── middleware/auth.js    # JWT validation for orchestrator
        │   ├── routes/
        │   │   ├── session.js        # POST /api/session/start|stop
        │   │   ├── files.js          # POST /api/files/write|edit
        │   │   ├── code.js           # GET file structure/content
        │   │   └── metrics.js        # GET /api/metrics
        │   ├── services/
        │   │   ├── kubernetesService.js  # Full K8s lifecycle management (1200+ lines)
        │   │   ├── s3Service.js          # S3 upload/download/delete for projects
        │   │   ├── sessionManager.js     # WebSocket session tracking + reconnect window
        │   │   ├── fileWatcher.js        # Chokidar watcher → WebSocket push
        │   │   ├── metricsExporter.js    # Active sessions + HPA metrics
        │   │   ├── codeDisplayService.js # File tree + content reading
        │   │   ├── projectBuilder.js     # Boilerplate cloning
        │   │   └── portAllocation.js     # Port management
        │   ├── utils/
        │   │   ├── portForwardManager.js # kubectl port-forward lifecycle
        │   │   └── fsUtils.js
        │   └── websocket/
        │       └── handler.js            # WebSocket connection handler
        ├── server.js
        └── package.json
```

---

## AI Workflow

### Phase 1: Planning (`planService.js`)

The planner receives the raw user prompt and the existing boilerplate file structure. It calls the OpenAI Chat Completions API with a strict system prompt that instructs the model to behave as a full-stack architect.

**Output format** — A JSON array of file specification objects:
```json
[
  {
    "path": "pages/index.jsx",
    "details": "Implementation instructions for this file...",
    "ui_details": "Exact layout, states, interactions description...",
    "features": "Feature 1; Feature 2; Feature 3",
    "edit": ""
  }
]
```

**Key constraints enforced by the system prompt:**
- Output must be valid JSON only (no markdown, no comments)
- Prefers edits to existing boilerplate files over creating duplicates
- Uses Next.js Pages Router with JSX only (no TypeScript)
- Uses TailwindCSS for all styling

### Phase 2: Code Generation (`codeService.js`)

Takes the plan array and calls OpenAI again, this time instructed to generate complete file contents.

**Output format:**
```json
[
  {
    "path": "pages/index.jsx",
    "content": "import React from 'react';\n..."
  }
]
```

### Phase 3: Project Building (`projectBuilder.js`)

1. Clones the `client_init/` boilerplate into `generated/client-{chatId}/`
2. Iterates over generated files and writes each to the correct path
3. Preserves Docker/K8s configuration files from the boilerplate
4. Returns `{ projectDirName, relativePath, writtenCount }`

### Phase 4: Code Editing (`codeEditService.js`)

For follow-up instructions:
1. Reads the last 10 messages from the conversation for context
2. Reads the current project file structure
3. Optionally loads key file contents (e.g., `pages/index.jsx`)
4. Sends a combined context + instruction to OpenAI to generate an edit plan
5. Generates updated full file contents (not diffs)
6. Overwrites changed files in the project directory

---

## Services Reference

### `authService.js`
- Generates a 6-digit numeric OTP
- Upserts `User` document by email
- Stores OTP on the user document
- Verifies OTP and signs a JWT (`userId` payload, 7-day expiry)

### `chatService.js`
- `createChat(userId, prompt)` — Creates a new chat document with UUID `chatId`
- `getChats(userId)` — Lists all chats for a user
- `getChat(chatId)` — Returns chat with full message history
- `addMessage(chatId, role, content)` — Appends a message
- `updateContainerInfo(chatId, {...})` — Persists Docker/K8s metadata

### `dockerService.js` *(lovable-docker only)*
- Connects to local Docker daemon via Dockerode
- Creates containers from `nextjs-app:latest` base image
- Mounts project directory as read-write volume (`/app`)
- Sets `WATCHPACK_POLLING=true` for reliable file-watching inside Docker
- Container command: `npm install (if needed) && npm run dev`
- Manages full lifecycle: `createAndRun`, `startExistingContainer`, `stopContainer`, `restartContainer`, `removeContainer`, `getContainerStatus`

### `portAllocation.js`
- Uses `get-port` to find a free port in the `3000–3100` range
- Returns the port to be bound on the host

### `orchestratorClient.js` *(lovable-aws only)*
- Static HTTP client class
- `startSession(userId, chatId, projectPath, token)` — Registers a session in the orchestrator
- `stopSession(userId)` — Terminates a session
- `writeFiles(chatId, files, createProject)` — Sends generated files to orchestrator
- `editFiles(chatId, files)` — Sends updated files to orchestrator

### `kubernetesService.js` *(lovable-minikube only)*
- Connects via `kubeconfig` file or in-cluster service account
- Creates `Deployment` with:
  - **Init container** (`amazon/aws-cli:latest`): Downloads project files from S3 at pod startup
  - **Main container** (`nextjs-app:latest`): Runs `npm run dev` with polling-based hot-reload
  - Resource limits: 250m–1000m CPU, 256Mi–1Gi memory
- Creates `Service`:
  - `NodePort` for local/minikube (IP/localhost base domain)
  - `ClusterIP` for production (with Ingress)
- Creates `Ingress` (nginx, path-based routing: `/chat/{chatId}/*`)
- Waits for deployment readiness (up to ~8 min timeout)
- Waits for app to respond on port 3000 via `kubectl exec` curl check (2 min timeout)
- Starts `kubectl port-forward` for local access
- `updateFilesInPod(chatId, files)` — Syncs code changes via `kubectl exec` with atomic writes and `touch` to trigger webpack rebuild
- `deleteDeployment(chatId)` — Cleans up all K8s resources

### `s3Service.js` *(lovable-minikube only)*
- `uploadFile(chatId, filePath, content)` — Single file upload with content-type detection
- `uploadProject(chatId, projectDir)` — Recursive directory upload (parallel)
- `downloadProject(chatId, projectDir)` — Full project download (paginated listing)
- `deleteProject(chatId)` — Removes all S3 objects for a project
- Excludes: `node_modules/`, `.next/`, `.git/`, `dist/`, `build/`, lock files

### `sessionManager.js` *(lovable-minikube only)*
- Singleton `Map<userId, Session>`
- Session contains: `chatId`, `ws` (WebSocket), `projectPath`, `disconnectTimer`, `fileWatcher`, `k8sResources`
- `startSession(userId, chatId, projectPath)` — Creates/replaces session
- `setWebSocket(userId, ws)` — Attaches WebSocket, sets up `close`/`error` handlers
- `handleDisconnect(userId)` — Starts 30-second reconnection timer before calling `stopSession()`
- `stopSession(userId)` — Closes WS, stops file watcher, deletes K8s resources, deletes local project files
- `sendToUser/sendToChat(id, message)` — Sends JSON over WebSocket

### `fileWatcher.js` *(lovable-minikube only)*
- Wraps `chokidar.watch()` on the project directory
- Ignores: dotfiles, `node_modules`, `.next`, `.git`, `dist`, `build`
- Debounced (500ms) structure change notification over WebSocket

### `metricsExporter.js` *(lovable-minikube only)*
- Exports `activeSessions` (WebSocket.OPEN sessions) and `activeChats` (total sessions)
- Designed for Kubernetes HPA custom metrics integration

---

## Database Models

### `User`
```
{
  email: String (unique, required),
  verificationCode: String,
  codeExpiry: Date,
  createdAt: Date
}
```

### `Chat`
```
{
  chatId: String (UUID, unique),
  userId: ObjectId → User,
  webAppName: String (default: "Untitled App"),
  messages: [
    { role: "user"|"assistant", content: String, timestamp: Date }
  ],
  projectDirName: String,         // e.g., "client-abc123"
  projectRelativePath: String,    // e.g., "generated/client-abc123"
  containerId: String,            // Docker container ID
  containerPort: Number,          // Host port (Docker variant)
  containerStatus: "building"|"running"|"stopped"|"removed",
  imageTag: String,               // Docker image tag
  createdAt: Date,
  updatedAt: Date
}
```

---

## API Documentation

All endpoints except `/api/auth/*` and `/health` require:
```
Authorization: Bearer <jwt_token>
```

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/request-token` | Send OTP to email. In dev mode, returns `code` in response. |
| POST | `/api/auth/verify` | Verify OTP → returns JWT token + user info |

**Request (request-token):**
```json
{ "email": "user@example.com" }
```

**Request (verify):**
```json
{ "email": "user@example.com", "code": "123456" }
```

**Response (verify):**
```json
{ "success": true, "token": "eyJ...", "user": { "id": "...", "email": "..." } }
```

---

### Chat Management

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/chats` | List all chats for authenticated user |
| GET | `/api/chat/:chatId` | Get specific chat with full message history |
| POST | `/api/chat/create` | Create chat + trigger full plan+codegen pipeline |
| POST | `/api/chat/:chatId/message` | Append a message to an existing chat |

**POST /api/chat/create — Request:**
```json
{ "prompt": "Build a blog application with authentication" }
```

**POST /api/chat/create — Response:**
```json
{ "chatId": "uuid", "chat": { ... } }
```

---

### AI Services

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/plan` | Generate implementation plan from prompt |
| POST | `/api/codegen` | Generate source files from plan |
| POST | `/api/code/edit/:chatId` | Context-aware code editing pass |

**POST /api/plan — Request:**
```json
{ "prompt": "Build a todo app with categories", "chatId": "uuid" }
```

**POST /api/plan — Response:**
```json
{
  "result": "[{\"path\":\"pages/index.jsx\",\"details\":\"...\",\"ui_details\":\"...\",\"features\":\"...\",\"edit\":\"\"}]",
  "chatId": "uuid"
}
```

**POST /api/code/edit/:chatId — Request:**
```json
{ "instruction": "Add a dark mode toggle" }
```

**POST /api/code/edit/:chatId — Response:**
```json
{
  "success": true,
  "plan": [...],
  "files": [...],
  "updated": { "fileCount": 2, "files": ["pages/index.jsx", "components/Toggle.jsx"] },
  "chatId": "uuid"
}
```

---

### Code Display

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/code/structure/:chatId` | Get file tree of generated project |
| GET | `/api/code/file/:chatId?filePath=pages/index.jsx` | Get file content |
| GET | `/api/code/default/:chatId` | Get default file (`pages/index.jsx`) |

**GET /api/code/structure/:chatId — Response:**
```json
{
  "structure": [
    {
      "type": "directory",
      "name": "pages",
      "path": "pages",
      "children": [
        { "type": "file", "name": "index.jsx", "path": "pages/index.jsx" }
      ]
    }
  ]
}
```

---

### Docker Management *(lovable-docker only)*

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/docker/run/:chatId` | Create + start container (first time) |
| POST | `/api/docker/start/:chatId` | Resume stopped container |
| POST | `/api/docker/stop/:chatId` | Stop running container |
| POST | `/api/docker/restart/:chatId` | Rebuild and restart container |
| POST | `/api/docker/remove/:chatId` | Delete container (preserves project files) |
| GET | `/api/docker/status/:chatId` | Query current container status |

**Container Status Values:** `building` → `running` → `stopped` → `removed`

**POST /api/docker/run/:chatId — Response:**
```json
{
  "success": true,
  "containerId": "abc123",
  "port": 3042,
  "status": "running",
  "url": "http://localhost:3042"
}
```

---

### Orchestrator Endpoints *(lovable-aws, lovable-minikube)*

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/session/start` | Start a user session + K8s/Docker resources |
| POST | `/api/session/stop` | Stop session + clean up resources |
| POST | `/api/files/write` | Write generated files (new project) |
| POST | `/api/files/edit` | Update files in existing project |
| GET | `/api/metrics` | Get active session metrics |

---

## Configuration

### Backend `.env` (lovable-docker)

```env
OPENAI_API_KEY=sk-...          # Required: OpenAI API key
MONGODB_URI=mongodb://localhost:27017/appbuilder  # Required: MongoDB URI
JWT_SECRET=your-secret-key     # Required: JWT signing key
PORT=3001                      # Optional (default: 3001)
ALLOWED_ORIGIN=http://localhost:3000  # Optional: CORS origin
OPENAI_MODEL=gpt-4o-mini       # Optional: GPT model (default: gpt-4o-mini)
NODE_ENV=development           # Optional: dev/production
```

### Backend `.env` (lovable-aws)

```env
OPENAI_API_KEY=sk-...
MONGODB_URI=mongodb://...
JWT_SECRET=your-secret-key
PORT=3001
ALLOWED_ORIGIN=http://localhost:3000
OPENAI_MODEL=gpt-4o-mini
ORCHESTRATOR_URL=http://localhost:3002  # Required: orchestrator service URL
```

### Orchestrator `.env` (lovable-minikube)

```env
PORT=3002
BACKEND_URL=http://localhost:3001
JWT_SECRET=your-secret-key       # Must match backend JWT_SECRET
ALLOWED_ORIGIN=http://localhost:3000
WORKSPACE_ROOT=/path/to/workspace

# Kubernetes
K8S_NAMESPACE=default
K8S_BASE_DOMAIN=localhost        # IP/hostname for ingress routing
K8S_BASE_IMAGE=nextjs-app:latest # Container image for Next.js apps
K8S_IMAGE_PULL_POLICY=IfNotPresent
KUBECONFIG=/home/user/.kube/config

# AWS S3 (optional — leave unset to disable)
AWS_S3_BUCKET=lovable-apps
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```

### Frontend `.env.local`

```env
NEXT_PUBLIC_BACKEND_URL=http://localhost:3001
```

### OpenAI Model Options

| Model | Notes |
|---|---|
| `gpt-4o-mini` | Default — fast and cost-effective |
| `gpt-4o` | Higher quality output |
| `gpt-4-turbo` | Large context window |
| `gpt-3.5-turbo` | Lowest cost |

---

## Installation & Setup

### Prerequisites (All Variants)

- **Node.js** 18+
- **MongoDB** (local or Atlas cloud)
- **OpenAI API Key**
- **npm** 8+

---

### lovable-docker — Local Docker

**Additional Prerequisites:** Docker Desktop or Docker Engine

#### 1. Backend Setup

```bash
cd lovable-docker/backend
npm install

# Create .env with your values (see Configuration above)
cp .env.example .env
```

#### 2. Build the Base Docker Image

```bash
cd lovable-docker/backend/client_init
docker build -f Dockerfile.dev -t nextjs-app:latest .
```

> This image is shared by ALL generated apps. Each app's code is mounted as a volume over it.

#### 3. Start the Backend

```bash
cd lovable-docker/backend
npm start
# Available at http://localhost:3001
```

#### 4. Frontend Setup

```bash
cd lovable-docker/frontend
npm install
npm run dev
# Available at http://localhost:3000
```

#### 5. Verify

```bash
curl http://localhost:3001/health   # → {"ok":true}
docker images | grep nextjs-app     # → nextjs-app:latest
```

---

### lovable-aws — AWS Orchestrator

**Additional Prerequisites:** Docker, AWS account (optional for S3)

#### 1. Backend

```bash
cd lovable-aws/backend
npm install
# Set ORCHESTRATOR_URL in .env
npm start
```

#### 2. Orchestrator (same machine or separate server)

```bash
cd lovable-aws/orchestrator   # (if present; otherwise use lovable-minikube/orchestrator)
npm install
npm start
# Available at http://localhost:3002
```

#### 3. Frontend

```bash
cd lovable-aws/frontend
npm install
npm run dev
```

---

### lovable-minikube — Kubernetes + S3

**Additional Prerequisites:** `kubectl`, `minikube` or any K8s cluster, AWS S3 bucket (optional)

#### 1. Start Minikube

```bash
minikube start --driver=docker
minikube addons enable ingress

# Load the base image into minikube's Docker registry
cd lovable-minikube/orchestrator  # or wherever client_init is
docker build -f client_init/Dockerfile.dev -t nextjs-app:latest client_init/
minikube image load nextjs-app:latest
```

#### 2. Backend

```bash
cd lovable-minikube/backend
npm install
# Set ORCHESTRATOR_URL=http://localhost:3002 in .env
npm start
```

#### 3. Orchestrator

```bash
cd lovable-minikube/orchestrator
npm install

# Configure .env:
# K8S_BASE_DOMAIN=<minikube ip>  (run: minikube ip)
# AWS_S3_BUCKET=your-bucket (or leave unset to disable S3)

npm start
# Available at http://localhost:3002
```

#### 4. Frontend

```bash
cd lovable-minikube/frontend
npm install
npm run dev
```

#### 5. For Production with Ingress (non-minikube)

```bash
# Set K8S_BASE_DOMAIN to your cluster's ingress domain:
K8S_BASE_DOMAIN=apps.yourdomain.com

# App URLs will be: http://apps.yourdomain.com/chat/{chatId}
```

---

## Frontend Pages

### `/login` — Login Page
- Email input field
- Requests OTP via `POST /api/auth/request-token`
- OTP input field (check backend console in dev mode)
- Verifies via `POST /api/auth/verify`, stores JWT in `localStorage`
- Redirects to `/` on success

### `/` — Dashboard (Home)
- Shows existing apps list from `GET /api/chats`
- New app creation form with textarea prompt
- `POST /api/chat/create` creates chat + triggers full AI pipeline
- Redirects to `/chat/{chatId}` after creation

### `/chat/[chatId]` — Chat Interface
- **Tab: Chat** — Conversation history + message input
  - AI responses trigger plan + codegen automatically
  - Follow-up messages trigger code edit pipeline
- **Tab: Preview** — Iframe embedding the running app URL
  - Container controls: Run, Start, Stop, Restart, Remove
  - Displays container status badge
- **Tab: Code** — Monaco Editor + File Explorer
  - `FileExplorer.jsx` renders recursive directory tree
  - Clicking a file loads it via `GET /api/code/file/:chatId?filePath=...`
  - Monaco Editor with syntax highlighting by file extension
  - Default file auto-loads on tab open

---

## Development Workflow

### Creating a New App

```
1. Login with email → enter OTP from console → get JWT
2. On dashboard, type app description → click "Create New App"
3. System automatically:
   a. Creates chat document in MongoDB
   b. Calls OpenAI for implementation plan
   c. Calls OpenAI for code generation
   d. Writes files to generated/client-{chatId}/
4. Redirect to /chat/{chatId}
5. Click "Run App" → container/pod starts
6. Live preview appears in iframe ~30-60 seconds later
```

### Making Changes

```
1. In the chat tab, type an instruction
   e.g., "Add a dark mode toggle to the header"
2. System:
   a. Reads last 10 messages for context
   b. Reads current file structure
   c. Loads key file contents
   d. Asks OpenAI for an edit plan
   e. Asks OpenAI to generate updated files
   f. Overwrites changed files
3. If container/pod is running, hot-reload reflects changes automatically
```

### Viewing Code

```
1. Click "Code" tab in chat interface
2. Browse file tree in left sidebar
3. Click any file to load it in Monaco Editor
4. Syntax highlighting auto-applies by file extension
```

### Container/Pod Management

| Action | Docker | Kubernetes |
|---|---|---|
| **Run** | Creates new container, allocates port | Creates Deployment + Service + Ingress |
| **Start** | Resumes stopped container | Scales deployment back up |
| **Stop** | Pauses running container | Stops session (WebSocket-driven) |
| **Restart** | Rebuilds and restarts | Re-deploys pod |
| **Remove** | Deletes container (files remain) | Deletes all K8s resources |

---

## Troubleshooting

### Common Issues

**`Base image 'nextjs-app:latest' not found`**
```bash
cd backend/client_init
docker build -f Dockerfile.dev -t nextjs-app:latest .
```

**`Failed to connect to MongoDB`**
- Verify `MONGODB_URI` in `.env`
- Ensure MongoDB is running: `mongod --dbpath /data/db`
- For Atlas: check network whitelist and connection string format

**`OpenAI API error / Invalid API key`**
- Verify `OPENAI_API_KEY` starts with `sk-`
- Check your OpenAI account has remaining credits
- Try lowering `OPENAI_MODEL` to `gpt-3.5-turbo` for cost savings

**App doesn't hot-reload inside Docker**
- Ensure `WATCHPACK_POLLING=true` is set in container environment (already default)
- For Windows hosts: polling is required for Docker volume mounts

**Kubernetes pod stuck in `Pending`**
- Check node resources: `kubectl describe pod <pod-name>`
- Minikube: `minikube status` — restart if needed
- Image not found: `minikube image load nextjs-app:latest`

**Ingress URL returns 404**
- Verify nginx ingress controller: `kubectl get pods -n ingress-nginx`
- Check `K8S_BASE_DOMAIN` matches your minikube IP (`minikube ip`)
- For local dev: port-forward is used automatically when `K8S_BASE_DOMAIN` is an IP

**S3 upload/download fails**
- Verify `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`
- Check bucket policy allows `s3:PutObject`, `s3:GetObject`, `s3:ListBucket`
- Leave `AWS_S3_BUCKET` unset to disable S3 and use local filesystem only

**OTP not received / verification fails**
- In `NODE_ENV=development`, the OTP is **printed to the backend server console**, not emailed
- OTPs expire after a short window — re-request if expired
- Check MongoDB for the `verificationCode` field in the User document

---

## Security Considerations

- **JWT Secret**: Use a strong random string (32+ chars) for `JWT_SECRET` in production
- **CORS**: Set `ALLOWED_ORIGIN` to your exact frontend domain — do not use `*` in production
- **Email OTP**: In production, integrate a real email provider (SendGrid, AWS SES, etc.) — the current dev implementation returns codes in API responses
- **Docker Socket**: The backend requires access to the Docker socket (`/var/run/docker.sock`) — restrict access in production
- **Kubernetes RBAC**: The orchestrator service account needs permissions to create/delete Deployments, Services, and Ingresses — use a minimal RBAC role
- **S3 Bucket**: Restrict bucket access with a dedicated IAM policy — use `s3:PutObject`, `s3:GetObject`, `s3:ListBucket`, `s3:DeleteObject` only on the specific bucket prefix

---

## License

This project is private. All rights reserved.
