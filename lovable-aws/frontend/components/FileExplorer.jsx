import { useState, useEffect, useCallback } from 'react';
import { getAuthHeaders } from '../lib/auth.js';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001';
const ORCHESTRATOR_URL = process.env.NEXT_PUBLIC_ORCHESTRATOR_URL || 'http://localhost:3002';

export default function FileExplorer({ chatId, onFileSelect, selectedFile, refreshTrigger }) {
  const [structure, setStructure] = useState([]);
  const [expanded, setExpanded] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadStructure = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${ORCHESTRATOR_URL}/api/code/structure/${chatId}`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) throw new Error('Failed to load structure');
      const data = await res.json();
      setStructure(data.structure || []);
      // Auto-expand root level directories
      const rootDirs = data.structure?.filter(item => item.type === 'directory') || [];
      setExpanded(new Set(rootDirs.map(d => d.path)));
    } catch (err) {
      setError(err.message || 'Failed to load file structure');
    } finally {
      setLoading(false);
    }
  }, [chatId]);

  useEffect(() => {
    if (chatId) loadStructure();
  }, [chatId, refreshTrigger, loadStructure]);

  function toggleExpand(path) {
    const newExpanded = new Set(expanded);
    if (newExpanded.has(path)) {
      newExpanded.delete(path);
    } else {
      newExpanded.add(path);
    }
    setExpanded(newExpanded);
  }

  function renderItem(item, level = 0) {
    const isExpanded = expanded.has(item.path);
    const isSelected = selectedFile === item.path;

    if (item.type === 'directory') {
      return (
        <div key={item.path}>
          <div
            className={`flex items-center py-1 px-2 hover:bg-slate-800 cursor-pointer select-none ${isSelected ? 'bg-slate-700' : ''}`}
            style={{ paddingLeft: `${level * 16 + 8}px` }}
            onClick={() => toggleExpand(item.path)}
          >
            <span className="mr-2 text-slate-400">
              {isExpanded ? '📂' : '📁'}
            </span>
            <span className="text-sm text-slate-300">{item.name}</span>
          </div>
          {isExpanded && item.children && (
            <div>
              {item.children.map(child => renderItem(child, level + 1))}
            </div>
          )}
        </div>
      );
    } else {
      const ext = item.path.split('.').pop();
      const icon = getFileIcon(ext);
      
      return (
        <div
          key={item.path}
          className={`flex items-center py-1 px-2 hover:bg-slate-800 cursor-pointer ${isSelected ? 'bg-primary-600/20 border-l-2 border-primary-500' : ''}`}
          style={{ paddingLeft: `${level * 16 + 8}px` }}
          onClick={() => onFileSelect(item.path)}
        >
          <span className="mr-2 text-slate-400">{icon}</span>
          <span className="text-sm text-slate-300">{item.name}</span>
        </div>
      );
    }
  }

  function getFileIcon(ext) {
    const icons = {
      'jsx': '⚛️',
      'js': '📄',
      'tsx': '📘',
      'ts': '📗',
      'css': '🎨',
      'json': '📋',
      'md': '📝',
      'html': '🌐',
    };
    return icons[ext] || '📄';
  }

  if (loading) {
    return (
      <div className="p-4 text-center text-slate-400 text-sm">
        Loading file structure...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 text-center text-red-400 text-sm">
        {error}
      </div>
    );
  }

  if (structure.length === 0) {
    return (
      <div className="p-4 text-center text-slate-400 text-sm">
        No files found
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      {structure.map(item => renderItem(item))}
    </div>
  );
}

