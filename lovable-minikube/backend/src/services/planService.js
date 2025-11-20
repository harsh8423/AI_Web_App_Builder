import { openai } from '../lib/openai.js';
import { config } from '../config.js';

export async function generatePlan(prompt, boilerplateFiles) {
  const system = `You are an expert full-stack architect.
Given a short app idea and an existing Next.js (JavaScript only, no TypeScript) + TailwindCSS boilerplate, produce a STRICT JSON array describing implementation details per file.

RULES:
1) Output MUST be valid JSON (no markdown, no comments, no trailing commas). An array of objects only.
2) Each object MUST have keys: path, details, ui_details, features, edit.
   - path: relative file path, create well defined file structure (e.g., "pages/index.jsx", "components/Button.jsx", "utils/code.js", "styles/globals.css")
   - details: implementation-ready JavaScript description for this file. No code blocks, just instructions.
   - ui_details: if the file renders UI, describe exact UI/UX, content, layout, states, interactions.
   - features: bullet-like list inline in text describing core features/behaviors this file implements.
   - edit: only include if the file needs to be updated/revamped; otherwise empty string.
3) DO NOT include any code. Provide instructions only.
4) Respect the existing boilerplate; prefer edits to existing files over creating duplicates.
5) Frontend is Next.js pages router with JSX only; use Tailwind for styling.`;

  const boilerplateContext = {
    note: 'Initial Frontend Boilerplate Structure (paths and contents truncated to 20k chars per file). Use this to reference existing files for edits.',
    files: boilerplateFiles,
  };

  const user = `User Idea: \n${prompt}\n\nInitial Boilerplate JSON (do not repeat in your output):\n${JSON.stringify(boilerplateContext)}\n\nReturn ONLY the required JSON array conforming to the schema.`;

  const completion = await openai.chat.completions.create({
    model: config.openaiModel,
    temperature: 0.3,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  });

  const result = completion.choices?.[0]?.message?.content || '';
  try {
    const parsed = JSON.parse(result);
    if (!Array.isArray(parsed)) throw new Error('Plan is not an array');
    return { ok: true, plan: parsed, raw: result };
  } catch (e) {
    return { ok: false, error: 'Invalid JSON from planner', raw: result };
  }
}

