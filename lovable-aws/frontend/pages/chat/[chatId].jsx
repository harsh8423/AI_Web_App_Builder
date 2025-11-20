import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import { getToken, getAuthHeaders, removeToken } from '../../lib/auth.js';
import FileExplorer from '../../components/FileExplorer.jsx';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001';
const ORCHESTRATOR_URL = process.env.NEXT_PUBLIC_ORCHESTRATOR_URL || 'http://localhost:3002';

// Dynamically import Monaco Editor (client-side only)
const Editor = dynamic(
  () => import('@monaco-editor/react'),
  { ssr: false }
);

export default function ChatPage() {
  const router = useRouter();
  const { chatId } = router.query;
  const [chat, setChat] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [plan, setPlan] = useState('');
  const [codegen, setCodegen] = useState('');
  const [autoProcessing, setAutoProcessing] = useState(false);
  const [containerStatus, setContainerStatus] = useState('removed');
  const [containerPort, setContainerPort] = useState(null);
  const [containerUrl, setContainerUrl] = useState(null);
  const [containerLoading, setContainerLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('preview');
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileContent, setFileContent] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileExplorerRefresh, setFileExplorerRefresh] = useState(0);
  const messagesEndRef = useRef(null);
  const hasProcessedInitial = useRef(false);
  const wsRef = useRef(null);

  useEffect(() => {
    if (!getToken()) {
      router.push('/login');
      return;
    }
    if (chatId) {
      loadChat();
      startSession();
    }

    // Cleanup: stop session and disconnect WebSocket when component unmounts
    return () => {
      stopSession();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [chatId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat?.messages]);

  // Auto-process initial prompt if chat is new (only 1 user message, no project yet)
  useEffect(() => {
    if (!chat || hasProcessedInitial.current) return;
    
    const messages = chat.messages || [];
    const userMessages = messages.filter(m => m.role === 'user');
    const hasProject = chat.projectDirName;
    
    // If chat has only 1 user message and no project, auto-process it
    if (userMessages.length === 1 && !hasProject && messages.length === 1 && !loading && !autoProcessing) {
      const initialPrompt = userMessages[0].content;
      hasProcessedInitial.current = true;
      setAutoProcessing(true);
      processPrompt(initialPrompt, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat]);

  async function loadChat() {
    try {
      const res = await fetch(`${BACKEND_URL}/api/chat/${chatId}`, {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        removeToken();
        router.push('/login');
        return;
      }
      const data = await res.json();
      setChat(data.chat);
      if (data.chat.containerStatus) {
        setContainerStatus(data.chat.containerStatus);
        setContainerPort(data.chat.containerPort);
        setContainerUrl(data.chat.containerUrl);
      }
      // Also check current status
      await checkContainerStatus();
      
      // Load default file if project exists
      if (data.chat.projectRelativePath && !selectedFile) {
        loadDefaultFile();
      }
    } catch (err) {
      console.error(err);
      setError('Failed to load chat');
    }
  }

  async function loadDefaultFile() {
    if (!chatId) return;
    setFileLoading(true);
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/code/default/${chatId}`, {
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setFileContent(data.content || '');
        setFileName(data.path || '');
        setSelectedFile(data.path);
      }
    } catch (err) {
      console.error('Failed to load default file:', err);
    } finally {
      setFileLoading(false);
    }
  }

  async function handleFileSelect(filePath) {
    if (!chatId || filePath === selectedFile) return;
    setSelectedFile(filePath);
    setFileLoading(true);
    setFileContent('');
    
    // Always use HTTP request for file content (more reliable than WebSocket)
    await loadFileViaHTTP(filePath);
  }

  async function loadFileViaHTTP(filePath) {
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/code/file/${chatId}?filePath=${encodeURIComponent(filePath)}`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to load file');
      }
      const data = await res.json();
      setFileContent(data.content || '');
      setFileName(data.path || filePath);
    } catch (err) {
      setFileContent(`// Error loading file: ${err.message}`);
      console.error('Failed to load file:', err);
    } finally {
      setFileLoading(false);
    }
  }

  async function checkContainerStatus() {
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/docker/status/${chatId}`, {
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setContainerStatus(data.status || 'removed');
        setContainerPort(data.port);
        setContainerUrl(data.url || null);
      }
    } catch (err) {
      console.error('Failed to check container status:', err);
    }
  }

  async function handleRunContainer() {
    if (!chat?.projectRelativePath) {
      setError('Project not built yet');
      return;
    }
    setContainerLoading(true);
    setError('');
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/docker/run/${chatId}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to run container');
      }
      const data = await res.json();
      setContainerStatus('running');
      setContainerPort(data.port);
      setContainerUrl(data.url || null);
      await loadChat();
    } catch (err) {
      setError(err.message || 'Failed to run container');
      setContainerStatus('stopped');
    } finally {
      setContainerLoading(false);
    }
  }

  async function handleStopContainer() {
    setContainerLoading(true);
    setError('');
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/docker/stop/${chatId}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to stop container');
      }
      setContainerStatus('stopped');
      await loadChat();
    } catch (err) {
      setError(err.message || 'Failed to stop container');
    } finally {
      setContainerLoading(false);
    }
  }

  async function handleStartContainer() {
    setContainerLoading(true);
    setError('');
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/docker/start/${chatId}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to start container');
      }
      const data = await res.json();
      setContainerStatus('running');
      setContainerPort(data.port);
      setContainerUrl(data.url || null);
      await loadChat();
    } catch (err) {
      setError(err.message || 'Failed to start container');
    } finally {
      setContainerLoading(false);
    }
  }

  async function handleRestartContainer() {
    setContainerLoading(true);
    setError('');
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/docker/restart/${chatId}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to restart container');
      }
      const data = await res.json();
      setContainerStatus('running');
      setContainerPort(data.port);
      setContainerUrl(data.url || null);
      await loadChat();
    } catch (err) {
      setError(err.message || 'Failed to restart container');
    } finally {
      setContainerLoading(false);
    }
  }

  async function handleRemoveContainer() {
    setContainerLoading(true);
    setError('');
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/docker/remove/${chatId}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to remove container');
      }
      setContainerStatus('removed');
      setContainerPort(null);
      setContainerUrl(null);
      await loadChat();
    } catch (err) {
      setError(err.message || 'Failed to remove container');
    } finally {
      setContainerLoading(false);
    }
  }

  async function startSession() {
    if (!chatId) return;
    try {
      // Start session via backend (which proxies to orchestrator)
      const res = await fetch(`${BACKEND_URL}/api/orchestrator/session/start/${chatId}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        console.error('Failed to start session');
        return;
      }

      const sessionData = await res.json();
      
      // Connect WebSocket to orchestrator
      const token = getToken();
      if (!token) {
        console.error('No token available for WebSocket connection');
        return;
      }
      
      // Construct the full WebSocket URL with token
      const wsProtocol = ORCHESTRATOR_URL.startsWith('https') ? 'wss' : 'ws';
      const wsHost = ORCHESTRATOR_URL.replace(/^https?:\/\//, '');
      // wsUrl from sessionData is like: /ws?userId=...&chatId=...
      // Add token to the query string
      const separator = sessionData.wsUrl.includes('?') ? '&' : '?';
      const wsUrl = `${wsProtocol}://${wsHost}${sessionData.wsUrl}${separator}token=${encodeURIComponent(token)}`;
      
      const ws = new WebSocket(wsUrl);
      
      ws.onopen = () => {
        console.log('WebSocket connected');
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          handleWebSocketMessage(message);
        } catch (err) {
          console.error('Error parsing WebSocket message:', err);
        }
      };

      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
      };

      ws.onclose = () => {
        console.log('WebSocket disconnected');
      };

      wsRef.current = ws;
    } catch (err) {
      console.error('Failed to start session:', err);
    }
  }

  async function stopSession() {
    try {
      await fetch(`${BACKEND_URL}/api/orchestrator/session/stop`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
    } catch (err) {
      console.error('Failed to stop session:', err);
    }
  }

  function handleWebSocketMessage(message) {
    switch (message.type) {
      case 'connected':
        console.log('WebSocket session connected');
        break;

      case 'structure-change':
        // Refresh file explorer when structure changes
        setFileExplorerRefresh(prev => prev + 1);
        break;

      case 'container-status':
        // Update container status
        if (message.status) {
          setContainerStatus(message.status.status || message.status);
          if (message.status.port) {
            setContainerPort(message.status.port);
          }
          if (message.status.url) {
            setContainerUrl(message.status.url);
          }
        }
        break;

      case 'pong':
        // Heartbeat response
        break;

      default:
        console.log('Unknown WebSocket message type:', message.type);
    }
  }

  async function processPrompt(userPrompt, isNewMessage = false) {
    setLoading(true);
    setError('');
    setPlan('');
    setCodegen('');

    try {
      // Fetch latest chat state to check if project exists
      let currentChatData = null;
      try {
        const chatRes = await fetch(`${BACKEND_URL}/api/chat/${chatId}`, {
          headers: getAuthHeaders(),
        });
        if (chatRes.ok) {
          const chatData = await chatRes.json();
          currentChatData = chatData.chat;
          // Update local state
          setChat(currentChatData);
        }
      } catch (err) {
        console.error('Failed to fetch chat:', err);
      }
      
      // Check if project exists - if yes, use edit endpoint; if no, use plan/codegen flow
      const hasProject = currentChatData?.projectRelativePath || currentChatData?.projectDirName || chat?.projectRelativePath || chat?.projectDirName;
      
      if (hasProject) {
        // Follow-up query: Use code edit endpoint
        try {
          const editRes = await fetch(`${BACKEND_URL}/api/code/edit/${chatId}`, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({ instruction: userPrompt }),
          });
          
          if (!editRes.ok) {
            const errorData = await editRes.json();
            throw new Error(errorData.error || `Edit failed: ${editRes.status}`);
          }

          const editData = await editRes.json();
          
          // Show plan and files info
          if (editData.plan) {
            try {
              setPlan(JSON.stringify(editData.plan, null, 2));
            } catch {}
          }
          
          if (editData.files) {
            try {
              setCodegen(JSON.stringify(editData.files, null, 2));
            } catch {}
          }

          // Reload chat to get updated messages
          await loadChat();
          
          // Refresh file explorer to show any new files
          setFileExplorerRefresh(prev => prev + 1);
          
          // Reload file explorer and currently selected file if it was modified
          if (editData.updated?.files && selectedFile) {
            const wasModified = editData.updated.files.includes(selectedFile);
            if (wasModified) {
              // Reload the currently selected file to show changes
              await handleFileSelect(selectedFile);
            }
          }
          
          // Show success message briefly
          setError('');
        } catch (editErr) {
          setError(editErr.message || 'Failed to edit code');
          throw editErr;
        }
      } else {
        // Initial prompt: Use plan → codegen flow
        // Add user message to chat via API (only if it's a new message, not the initial one)
        if (isNewMessage) {
          try {
            await fetch(`${BACKEND_URL}/api/chat/${chatId}/message`, {
              method: 'POST',
              headers: getAuthHeaders(),
              body: JSON.stringify({ role: 'user', content: userPrompt }),
            });
          } catch {}
        }

        // Step 1: Plan
        const planRes = await fetch(`${BACKEND_URL}/api/plan`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ prompt: userPrompt, chatId }),
        });
        if (!planRes.ok) throw new Error(`Plan failed: ${planRes.status}`);
        const planData = await planRes.json();
        const planText = planData.result || '';
        setPlan(planText);

        // Step 2: Codegen
        let planArray = [];
        try { planArray = JSON.parse(planText); } catch {}
        const codeRes = await fetch(`${BACKEND_URL}/api/codegen`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ plan: planArray.length ? planArray : planText, chatId }),
        });
        if (!codeRes.ok) throw new Error(`Codegen failed: ${codeRes.status}`);
        const codeData = await codeRes.json();
        setCodegen(codeData.result || '');

        await loadChat();
      }
    } catch (err) {
      setError(err.message || 'Something went wrong');
    } finally {
      setLoading(false);
      setAutoProcessing(false);
    }
  }

  async function handleSendMessage(e) {
    e.preventDefault();
    if (!prompt.trim() || loading) return;
    const userPrompt = prompt;
    setPrompt('');
    await processPrompt(userPrompt, true);
  }


  if (!chat && !error) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="text-slate-400">Loading chat...</div>
      </div>
    );
  }

  function getLanguageFromExtension(fileName) {
    const ext = fileName.split('.').pop()?.toLowerCase();
    const langMap = {
      'jsx': 'javascript',
      'js': 'javascript',
      'tsx': 'typescript',
      'ts': 'typescript',
      'css': 'css',
      'json': 'json',
      'md': 'markdown',
      'html': 'html',
    };
    return langMap[ext] || 'plaintext';
  }

  const previewUrl = containerStatus === 'running' && (containerUrl || containerPort)
    ? (containerUrl || `http://localhost:${containerPort}`)
    : null;

  return (
    <div className="h-screen bg-slate-950 flex flex-col overflow-hidden">
      <header className="glass border-b border-slate-700 p-4 flex-shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.push('/')}
              className="text-slate-400 hover:text-slate-200"
            >
              ← Back
            </button>
            <h1 className="text-xl font-bold text-slate-100">
              {chat?.webAppName || 'Chat'}
            </h1>
            {chat?.projectRelativePath && (
              <div className="text-xs text-slate-400">
                {chat.projectRelativePath}
              </div>
            )}
          </div>
          
          {chat?.projectRelativePath && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={handleRunContainer}
                disabled={containerLoading || containerStatus === 'running' || containerStatus === 'building'}
                className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm font-medium"
              >
                {containerLoading && containerStatus === 'building' ? 'Building...' : containerStatus === 'running' ? 'Running' : 'Run App'}
              </button>
              
              {containerStatus === 'stopped' && (
                <button
                  onClick={handleStartContainer}
                  disabled={containerLoading}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm font-medium"
                >
                  Start
                </button>
              )}
              
              {containerStatus === 'running' && (
                <button
                  onClick={handleRestartContainer}
                  disabled={containerLoading}
                  className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm font-medium"
                >
                  Restart
                </button>
              )}
              
              <button
                onClick={handleStopContainer}
                disabled={containerLoading || containerStatus !== 'running'}
                className="px-4 py-2 rounded-lg bg-yellow-600 hover:bg-yellow-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm font-medium"
              >
                Stop
              </button>
              
              <button
                onClick={handleRemoveContainer}
                disabled={containerLoading || containerStatus === 'removed'}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm font-medium"
              >
                Remove
              </button>
              
              {containerStatus !== 'removed' && (
                <span className="text-xs text-slate-400 px-2">
                  Status: <span className="capitalize">{containerStatus}</span>
                  {containerUrl && ` - ${containerUrl}`}
                  {!containerUrl && containerPort && ` :${containerPort}`}
                </span>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Left Side - Chat */}
        <div className="w-[40%] flex flex-col overflow-hidden border-r border-slate-700 min-w-0 h-full">
          <div className="flex-1 overflow-y-auto p-4 md:p-6 min-h-0">
            <div className="max-w-3xl mx-auto space-y-4">
          {chat?.messages?.map((msg, idx) => {
            const isJson = msg.content?.trim().startsWith('[') || msg.content?.trim().startsWith('{');
            const displayContent = isJson && msg.content.length > 300 
              ? msg.content.substring(0, 300) + '\n... (truncated)'
              : msg.content;
            
            return (
              <div
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`rounded-xl p-4 max-w-[80%] ${
                    msg.role === 'user'
                      ? 'bg-primary-600 text-white'
                      : 'glass border border-slate-700 text-slate-200'
                  }`}
                >
                  <pre className="whitespace-pre-wrap break-words text-sm font-mono">
                    {displayContent}
                  </pre>
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex justify-start">
              <div className="glass rounded-xl p-4 border border-slate-700 text-slate-400">
                Generating...
              </div>
            </div>
          )}

          {error && (
            <div className="glass rounded-xl p-4 border border-red-500/30 text-red-300">
              {error}
            </div>
          )}

              <div ref={messagesEndRef} />
            </div>
          </div>

          <footer className="glass border-t border-slate-700 p-4 flex-shrink-0">
            <form onSubmit={handleSendMessage}>
              <div className="flex gap-3">
                <textarea
                  className="flex-1 rounded-xl bg-slate-900/60 border border-slate-700 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/30 outline-none p-3 resize-none"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={chat?.projectRelativePath ? "Make edits to your app..." : "Describe your app idea..."}
                  rows={2}
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-6 py-3 rounded-xl font-semibold bg-primary-600 hover:bg-primary-500 disabled:opacity-60 transition-colors"
                >
                  {loading ? '...' : 'Send'}
                </button>
              </div>
            </form>
          </footer>
        </div>

        {/* Right Side - Preview & Code */}
        <div className="w-[60%] flex flex-col border-l border-slate-700 bg-slate-900 min-w-0 h-full overflow-hidden">
          {/* Tabs */}
          <div className="glass border-b border-slate-700 flex flex-shrink-0">
            <button
              onClick={() => setActiveTab('preview')}
              className={`px-4 py-2 text-sm font-medium transition-colors ${
                activeTab === 'preview'
                  ? 'text-primary-400 border-b-2 border-primary-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Preview
            </button>
            <button
              onClick={() => setActiveTab('code')}
              className={`px-4 py-2 text-sm font-medium transition-colors ${
                activeTab === 'code'
                  ? 'text-primary-400 border-b-2 border-primary-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Code
            </button>
          </div>

          {/* Tab Content */}
          {activeTab === 'preview' ? (
            <div className="flex-1 relative bg-slate-950 overflow-hidden min-h-0">
              {previewUrl ? (
                <>
                  <div className="glass border-b border-slate-700 p-2 flex items-center justify-between">
                    <span className="text-xs text-slate-400">Live Preview</span>
                    <a
                      href={previewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-primary-400 hover:text-primary-300"
                    >
                      Open in new tab →
                    </a>
                  </div>
                  <iframe
                    src={previewUrl}
                    className="w-full h-full border-0 bg-white"
                    title="App Preview"
                    sandbox="allow-same-origin allow-scripts allow-popups allow-forms allow-modals"
                    key={`preview-${containerUrl || containerPort}-${containerStatus}-${fileExplorerRefresh}`}
                    onError={() => {
                      console.error('Preview iframe failed to load');
                    }}
                  />
                </>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="text-center">
                    <div className="text-slate-400 mb-2">
                      {containerStatus === 'removed' 
                        ? '💻 Run the app to see preview'
                        : containerStatus === 'building' || containerStatus === 'stopped'
                        ? `⏸️ Container is ${containerStatus}. Start it to see preview.`
                        : '🔌 Container not running'}
                    </div>
                    {containerStatus === 'removed' && (
                      <p className="text-xs text-slate-500 mt-1">
                        Click "Run App" to start
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex overflow-hidden min-h-0">
              {/* File Explorer Sidebar */}
              <div className="w-56 border-r border-slate-700 bg-slate-900 flex flex-col">
                <div className="glass border-b border-slate-700 p-2">
                  <h3 className="text-xs font-semibold text-slate-300">Explorer</h3>
                </div>
                <div className="flex-1 overflow-hidden">
                  {chat?.projectRelativePath ? (
                    <FileExplorer
                      chatId={chatId}
                      onFileSelect={handleFileSelect}
                      selectedFile={selectedFile}
                      refreshTrigger={fileExplorerRefresh}
                    />
                  ) : (
                    <div className="p-4 text-center text-slate-400 text-sm">
                      Project not built yet
                    </div>
                  )}
                </div>
              </div>

              {/* Code Editor */}
              <div className="flex-1 flex flex-col overflow-hidden">
                {fileName && (
                  <div className="glass border-b border-slate-700 p-2 flex items-center justify-between">
                    <span className="text-xs text-slate-300 font-mono">{fileName}</span>
                    {fileLoading && (
                      <span className="text-xs text-slate-400">Loading...</span>
                    )}
                  </div>
                )}
                <div className="flex-1 overflow-hidden">
                  {fileLoading ? (
                    <div className="h-full flex items-center justify-center">
                      <div className="text-slate-400 text-sm">Loading file...</div>
                    </div>
                  ) : fileContent ? (
                    <Editor
                      height="100%"
                      language={getLanguageFromExtension(fileName)}
                      value={fileContent}
                      theme="vs-dark"
                      options={{
                        readOnly: true,
                        minimap: { enabled: false },
                        fontSize: 14,
                        wordWrap: 'on',
                        scrollBeyondLastLine: false,
                        automaticLayout: true,
                      }}
                    />
                  ) : (
                    <div className="h-full flex items-center justify-center">
                      <div className="text-center">
                        <div className="text-slate-400 mb-2">📁 Select a file to view</div>
                        <p className="text-xs text-slate-500">
                          Choose a file from the explorer
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

