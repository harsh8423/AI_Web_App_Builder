import { openai } from '../lib/openai.js';
import { config } from '../config.js';
import { getChatById } from './chatService.js';
import fs from 'fs';
import path from 'path';

/**
 * Get the last N messages from chat history
 */
export async function getRecentMessages(chatId, limit = 10) {
  const chat = await getChatById(chatId);
  if (!chat || !chat.messages) return [];
  
  const messages = chat.messages || [];
  // Return last N messages, maintaining order
  return messages.slice(-limit);
}

/**
 * Get file structure of the existing codebase
 * Simple implementation - returns array of file paths
 */
export function getExistingFileStructure(projectRelativePath) {
  try {
    const workspaceRoot = process.cwd();
    const absProjectPath = path.isAbsolute(projectRelativePath)
      ? projectRelativePath
      : path.join(workspaceRoot, projectRelativePath);

    if (!fs.existsSync(absProjectPath)) {
      return [];
    }

    const structure = [];
    
    function walkDir(dir, relativePath = '') {
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          const relPath = path.join(relativePath, entry.name);
          const normalizedPath = relPath.replace(/\\/g, '/');

          // Skip build artifacts and dependencies
          if (entry.name === 'node_modules' || 
              entry.name === '.next' || 
              entry.name === '.git' ||
              entry.name === 'dist' ||
              entry.name.startsWith('.')) {
            continue;
          }

          if (entry.isDirectory()) {
            structure.push({
              type: 'directory',
              name: entry.name,
              path: normalizedPath,
            });
            walkDir(fullPath, relPath);
          } else if (entry.isFile()) {
            structure.push({
              type: 'file',
              name: entry.name,
              path: normalizedPath,
            });
          }
        }
      } catch (err) {
        console.error('Error reading directory:', err);
      }
    }

    walkDir(absProjectPath);
    return structure;
  } catch (error) {
    console.error('Error getting file structure:', error);
    return [];
  }
}

/**
 * Get contents of key files from the existing codebase
 * Returns truncated versions for context
 */
export function getExistingFilesContext(projectRelativePath, maxFiles = 20, maxCharsPerFile = 15000) {
  const workspaceRoot = process.cwd();
  const absProjectPath = path.isAbsolute(projectRelativePath)
    ? projectRelativePath
    : path.join(workspaceRoot, projectRelativePath);

  if (!fs.existsSync(absProjectPath)) {
    return [];
  }

  const files = [];
  
  function walkDir(dir, relativePath = '') {
    if (files.length >= maxFiles) return;
    
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      
      for (const entry of entries) {
        if (files.length >= maxFiles) break;
        
        const fullPath = path.join(dir, entry.name);
        const relPath = path.join(relativePath, entry.name);
        const normalizedPath = relPath.replace(/\\/g, '/');

        // Skip build artifacts and dependencies
        if (entry.name === 'node_modules' ||
            entry.name === '.next' ||
            entry.name === '.git' ||
            entry.name === 'dist' ||
            entry.name.startsWith('.')) {
          continue;
        }

        if (entry.isDirectory()) {
          walkDir(fullPath, relPath);
        } else if (entry.isFile()) {
          // Only include code files
          const ext = path.extname(entry.name).toLowerCase();
          const codeExtensions = ['.js', '.jsx', '.ts', '.tsx', '.css', '.json', '.md'];
          
          if (codeExtensions.includes(ext)) {
            try {
              let content = fs.readFileSync(fullPath, 'utf8');
              if (content.length > maxCharsPerFile) {
                content = content.slice(0, maxCharsPerFile) + '\n/* ... truncated for context ... */';
              }
              files.push({
                path: normalizedPath,
                content: content,
              });
            } catch (err) {
              // Skip files that can't be read
              console.warn(`Could not read file ${fullPath}:`, err.message);
            }
          }
        }
      }
    } catch (err) {
      console.error('Error reading directory:', err);
    }
  }

  walkDir(absProjectPath);
  return files;
}

/**
 * Build comprehensive system prompt for code editing
 */
function buildSystemPrompt(instructions, recentMessages, fileStructure, existingFiles) {
  let prompt = `You are a senior full-stack JavaScript engineer specializing in Next.js applications.
You will receive a follow-up instruction to edit an existing codebase.

CRITICAL REQUIREMENTS:
1. You MUST analyze the user's follow-up instruction carefully
2. You MUST plan what files need to be changed or created
3. You MUST generate the FULL, COMPLETE code for each file that needs changes
4. When regenerating files, you MUST include the complete content, not just the changes
5. Only modify files that are actually affected by the instruction
6. Maintain consistency with the existing codebase structure and patterns

TECHNICAL CONSTRAINTS:
- JavaScript only (no TypeScript)
- Next.js pages router conventions
- TailwindCSS for styling
- Follow existing code patterns and structure

OUTPUT FORMAT:
You will first generate a PLAN, then generate CODE.
- PLAN: A JSON array of objects with { path, details, ui_details, features, edit }
- CODE: A JSON array of objects with { path, content } where content is the FULL file content

The existing codebase structure and recent conversation context are provided below.`;

  // Add conversation context
  if (recentMessages && recentMessages.length > 0) {
    prompt += '\n\n=== RECENT CONVERSATION CONTEXT ===\n';
    recentMessages.forEach((msg, idx) => {
      prompt += `\n[${msg.role.toUpperCase()}]: ${msg.content.substring(0, 500)}${msg.content.length > 500 ? '...' : ''}\n`;
    });
  }

  // Add file structure
  if (fileStructure && fileStructure.length > 0) {
    prompt += '\n\n=== EXISTING CODEBASE FILE STRUCTURE ===\n';
    function formatStructure(items, indent = '') {
      items.forEach(item => {
        if (item.type === 'directory') {
          prompt += `${indent}📁 ${item.name}/\n`;
          if (item.children) {
            formatStructure(item.children, indent + '  ');
          }
        } else {
          prompt += `${indent}📄 ${item.name}\n`;
        }
      });
    }
    formatStructure(fileStructure);
  }

  // Add key file contents for context
  if (existingFiles && existingFiles.length > 0) {
    prompt += '\n\n=== KEY FILES CONTENT (for context) ===\n';
    existingFiles.forEach(file => {
      prompt += `\n--- File: ${file.path} ---\n${file.content}\n`;
    });
  }

  prompt += `\n\n=== USER INSTRUCTION ===\n${instructions}\n\nPlease analyze the instruction and the existing codebase, then generate a plan followed by the complete code for files that need to be changed.`;

  return prompt;
}

/**
 * Generate plan for code edits
 */
async function generateEditPlan(userInstruction, recentMessages, fileStructure, existingFiles) {
  const systemPrompt = buildSystemPrompt(
    userInstruction,
    recentMessages,
    fileStructure,
    existingFiles
  );

  const system = `You are an expert full-stack architect.
Given a follow-up instruction and an existing Next.js codebase, produce a STRICT JSON array describing what files need to be modified or created.

RULES:
1) Output MUST be valid JSON (no markdown, no comments, no trailing commas). An array of objects only.
2) Each object MUST have keys: path, details, ui_details, features, edit.
   - path: relative file path (e.g., "pages/index.jsx", "components/Button.jsx")
   - details: implementation-ready JavaScript description for this file. No code blocks, just instructions.
   - ui_details: if the file renders UI, describe exact UI/UX, content, layout, states, interactions.
   - features: bullet-like list inline in text describing core features/behaviors this file implements.
   - edit: "true" if editing existing file, "new" if creating new file, empty string if unchanged.
3) DO NOT include any code. Provide instructions only.
4) Only include files that actually need changes based on the user's instruction.
5) Analyze the conversation context to understand what changes are needed.`;

  const userMessage = `${systemPrompt}\n\nReturn ONLY the required JSON array conforming to the schema.`;

  const completion = await openai.chat.completions.create({
    model: config.openaiModel,
    temperature: 0.3,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userMessage }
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

/**
 * Generate code from edit plan
 */
async function generateEditCode(planArray, existingFiles, recentMessages, userInstruction, fileStructure) {
  const system = `You are a senior JavaScript engineer.
You will receive a structured plan array describing what to edit in an existing Next.js codebase based on a user's follow-up instruction. Generate ACTUAL CODE for each file that needs changes.

CRITICAL: 
- You MUST regenerate the FULL, COMPLETE code for each file, not just the changes
- Include all imports, functions, components, and logic
- Maintain consistency with existing code patterns
- Only modify files specified in the plan
- If a file is marked with edit="true", you MUST provide the complete updated content

STRICT OUTPUT FORMAT:
- Return ONLY a valid JSON array (no markdown, no comments, no trailing commas).
- Each item: { path: string, content: string }
- path MUST match the plan's path.
- content MUST be full file contents, ready to save (not a diff, not partial code).

CONSTRAINTS:
- JavaScript only (no TypeScript).
- Next.js pages router conventions.
- TailwindCSS classes for styling.
- For existing files being edited, produce the FULL updated content.`;

  const contextPrompt = buildSystemPrompt(userInstruction, recentMessages, fileStructure, existingFiles);

  const instruction = {
    plan: planArray,
    note: 'Generate complete code files based on the plan. For files marked with edit="true", regenerate the full updated content. Maintain existing code structure and patterns where possible.',
    existingFiles: existingFiles,
    userInstruction: userInstruction,
  };

  const userMessage = `${contextPrompt}\n\n=== PLAN ===\n${JSON.stringify(planArray, null, 2)}\n\n=== INSTRUCTION ===\nGenerate the complete code for each file in the plan. Return only the JSON array.`;

  const completion = await openai.chat.completions.create({
    model: config.openaiModel,
    temperature: 0.2,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userMessage }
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

/**
 * Main function to edit code based on follow-up instruction
 */
export async function editCodeFromInstruction(chatId, userInstruction) {
  try {
    // Get chat to verify it exists and get project path
    const chat = await getChatById(chatId);
    if (!chat) {
      throw new Error('Chat not found');
    }

    if (!chat.projectRelativePath) {
      throw new Error('Project not built yet. Cannot edit without an existing project.');
    }

    // Get context: recent messages, file structure, existing files
    const recentMessages = await getRecentMessages(chatId, 10);
    const fileStructure = getExistingFileStructure(chat.projectRelativePath);
    // const existingFiles = getExistingFilesContext(chat.projectRelativePath, 30, 15000);
    const existingFiles = [];

    // Generate plan
    const planResult = await generateEditPlan(
      userInstruction,
      recentMessages,
      fileStructure,
      existingFiles
    );

    if (!planResult.ok) {
      return {
        ok: false,
        error: planResult.error || 'Failed to generate plan',
        raw: planResult.raw,
      };
    }

    // Generate code from plan
    const codeResult = await generateEditCode(
      planResult.plan,
      existingFiles,
      recentMessages,
      userInstruction,
      fileStructure
    );

    if (!codeResult.ok) {
      return {
        ok: false,
        error: codeResult.error || 'Failed to generate code',
        plan: planResult.plan,
        raw: codeResult.raw,
      };
    }

    return {
      ok: true,
      plan: planResult.plan,
      files: codeResult.files,
      raw: {
        plan: planResult.raw,
        code: codeResult.raw,
      },
    };
  } catch (error) {
    console.error('Error in editCodeFromInstruction:', error);
    return {
      ok: false,
      error: error.message || 'Failed to edit code',
    };
  }
}
