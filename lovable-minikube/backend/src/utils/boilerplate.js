import fs from 'fs';
import path from 'path';

export function listClientInitFiles(baseDir) {
  const results = [];
  function walk(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(currentDir, entry.name);
      const rel = path.relative(baseDir, abs).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        walk(abs);
      } else {
        let content = '';
        try {
          content = fs.readFileSync(abs, 'utf8');
        } catch {}
        if (content && content.length > 20000) {
          content = content.slice(0, 20000) + '\n/* ... truncated ... */';
        }
        results.push({ path: rel, content });
      }
    }
  }
  if (fs.existsSync(baseDir)) walk(baseDir);
  return results;
}

