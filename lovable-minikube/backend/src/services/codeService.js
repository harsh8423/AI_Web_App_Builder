import { openai } from '../lib/openai.js';
import { config } from '../config.js';

export async function generateCodeFromPlan(planArray, boilerplateFiles) {
  const system = `You are a senior JavaScript engineer.
You will receive a structured plan array describing what to implement per file for a Next.js (pages router, JSX only) + TailwindCSS app. Generate ACTUAL CODE for each file.

STRICT OUTPUT FORMAT:
- Return ONLY a valid JSON array (no markdown, no comments, no trailing commas).
- Each item: { path: string, content: string }
- path MUST match or be derived from the plan's path.
- content MUST be full file contents, ready to save.

CONSTRAINTS:
- JavaScript only (no TypeScript).
- Next.js pages router conventions.
- TailwindCSS classes for styling.
- For existing files in the boilerplate, produce the full updated content.
`;

  const instruction = {
    plan: planArray,
    note: 'Use plan details to produce complete code files. Prefer concise, production-quality code with clear naming and no dead code.',
    boilerplate: {
      note: 'Frontend boilerplate snapshot (truncated). Use to inform edits vs new files.',
      files: boilerplateFiles,
    }
  };

  const completion = await openai.chat.completions.create({
    model: config.openaiModel,
    temperature: 0.2,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(instruction) }
    ]
  });

  const result = completion.choices?.[0]?.message?.content || '';
  try {
    const parsed = JSON.parse(result);
    if (!Array.isArray(parsed)) throw new Error('Codegen is not an array');
    return { ok: true, files: parsed, raw: result };
  } catch (e) {
    return { ok: false, error: 'Invalid JSON from codegen', raw: result };
  }
}
