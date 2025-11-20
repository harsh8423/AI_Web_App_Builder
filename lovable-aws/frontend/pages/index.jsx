import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { getToken, getAuthHeaders, removeToken } from '../lib/auth.js';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001';

export default function Home() {
  const router = useRouter();
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [chats, setChats] = useState([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [token, setToken] = useState(null);

  useEffect(() => {
    const t = getToken();
    setToken(t);
    if (!t) {
      router.push('/login');
      return;
    }
    loadChats();
  }, []);

  async function loadChats() {
    try {
      const res = await fetch(`${BACKEND_URL}/api/chats`, {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        removeToken();
        router.push('/login');
        return;
      }
      const data = await res.json();
      setChats(data.chats || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingChats(false);
    }
  }

  async function handleCreateChat(e) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${BACKEND_URL}/api/chat/create`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ prompt }),
      });
      if (!res.ok) throw new Error(`Failed: ${res.status}`);
      const data = await res.json();
      router.push(`/chat/${data.chatId}`);
    } catch (err) {
      setError(err.message || 'Failed to create chat');
      setLoading(false);
    }
  }

  if (!token) return null;

  return (
    <div className="min-h-screen bg-slate-950 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl md:text-5xl font-extrabold bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent">
              AI App Builder
            </h1>
            <p className="text-slate-300 mt-2">Create web apps with AI assistance</p>
          </div>
          <button
            onClick={() => {
              removeToken();
              router.push('/login');
            }}
            className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 transition-colors text-sm"
          >
            Logout
          </button>
        </header>

        <form onSubmit={handleCreateChat} className="glass rounded-2xl p-4 md:p-6">
          <label className="block text-sm text-slate-300 mb-2">Create New App</label>
          <textarea
            className="w-full h-32 rounded-xl bg-slate-900/60 border border-slate-700 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/30 outline-none p-4 resize-y"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g., Build a blog with auth, posts, comments"
          />
          <div className="mt-4 flex items-center gap-3">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl font-semibold bg-primary-600 hover:bg-primary-500 disabled:opacity-60 disabled:cursor-not-allowed transition-colors shadow-lg shadow-primary-900/40"
            >
              {loading ? 'Creating...' : 'Create New App'}
            </button>
          </div>
        </form>

        {error && (
          <div className="glass rounded-xl p-4 border border-red-500/30 text-red-300">
            {error}
          </div>
        )}

        <div className="glass rounded-2xl p-4 md:p-6">
          <h2 className="text-xl font-bold mb-4 text-slate-100">Previous Apps</h2>
          {loadingChats ? (
            <div className="text-slate-400">Loading...</div>
          ) : chats.length === 0 ? (
            <div className="text-slate-400 text-center py-8">No apps created yet</div>
          ) : (
            <div className="space-y-3">
              {chats.map((chat) => (
                <button
                  key={chat.chatId}
                  onClick={() => router.push(`/chat/${chat.chatId}`)}
                  className="w-full text-left glass rounded-xl p-4 hover:bg-slate-800/50 transition-colors border border-slate-700 hover:border-primary-500/50"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-100">{chat.webAppName || 'Untitled App'}</h3>
                      <p className="text-xs text-slate-400 mt-1">
                        {chat.messages?.length || 0} messages · {new Date(chat.updatedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="text-primary-400">→</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
