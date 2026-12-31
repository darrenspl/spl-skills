#!/usr/bin/env node
/**
 * parse-sessions.mjs ,  Extract session metadata from Claude Code JSONL conversation logs
 *
 * Usage: node parse-sessions.mjs <claude-projects-folder-path>
 *
 * Outputs JSON array of sessions with metadata needed for .ai-chats repair.
 * Filters out: agent subprocesses, Haiku auto-summaries, tiny throwaway sessions.
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, basename } from 'path';

const projectDir = process.argv[2];
if (!projectDir) {
  console.error('Usage: node parse-sessions.mjs <claude-projects-folder-path>');
  process.exit(1);
}

// Model name mapping for filenames (no spaces, dashes only)
// A genuine auto-summary log opens with the summary prompt and little else. Anything
// longer is a real session that happens to quote it.
const AUTO_SUMMARY_MAX_CHARS = 2000;

const MODEL_MAP = {
  'claude-opus-4-6': 'Opus-4.6',
  'claude-sonnet-4-6': 'Sonnet-4.6',
  'claude-haiku-4-5-20251001': 'Haiku-4.5',
  'claude-sonnet-4-5-20250514': 'Sonnet-4.5',
  'claude-opus-4-5-20250514': 'Opus-4.5',
  'claude-3-5-sonnet-20241022': 'Sonnet-3.5',
  'claude-3-opus-20240229': 'Opus-3',
};

function mapModel(rawModel) {
  return MODEL_MAP[rawModel] || rawModel || 'Unknown';
}

function parseJSONL(filePath) {
  const content = readFileSync(filePath, 'utf8');
  const lines = content.split('\n').filter(Boolean);
  const records = [];
  for (const line of lines) {
    try {
      records.push(JSON.parse(line));
    } catch {
      // skip malformed lines
    }
  }
  return records;
}

function extractSessionMeta(records, fileName) {
  let firstTimestamp = null;
  let lastTimestamp = null;
  let model = null;
  let userMessages = [];
  let assistantTexts = [];
  let exchangeCount = 0;
  let cwd = null;
  let gitBranch = null;
  let version = null;
  let isAutoSummary = false;

  for (const rec of records) {
    // Track timestamps
    if (rec.timestamp) {
      if (!firstTimestamp) firstTimestamp = rec.timestamp;
      lastTimestamp = rec.timestamp;
    }

    // Detect auto-summary sessions (Haiku generating conversation summaries)
    if (rec.type === 'user' && rec.message) {
      const content = typeof rec.message.content === 'string'
        ? rec.message.content
        : JSON.stringify(rec.message.content || '');

      // Anchor to the FIRST user turn only. A real session that merely discusses this
      // parser (or pastes its source) quotes the detection string too, and a substring
      // match anywhere used to silently drop that whole session. Real auto-summary logs
      // open with this prompt and are short, so gate on both.
      if (exchangeCount === 0 &&
          content.length < AUTO_SUMMARY_MAX_CHARS &&
          content.includes('Please write a concise, factual summary of this conversation')) {
        isAutoSummary = true;
      }

      if (!content.startsWith('[') && content.length > 5) {
        userMessages.push(content);
      } else if (content.startsWith('[')) {
        // Array content (structured messages) - try to extract text
        try {
          const arr = JSON.parse(content);
          for (const item of arr) {
            if (item.type === 'text' && item.text) {
              if (exchangeCount === 0 &&
                  item.text.length < AUTO_SUMMARY_MAX_CHARS &&
                  item.text.includes('Please write a concise, factual summary')) {
                isAutoSummary = true;
              }
              userMessages.push(item.text);
            }
          }
        } catch {
          userMessages.push(content);
        }
      }

      exchangeCount++;

      // Extract metadata from user messages
      if (!cwd && rec.cwd) cwd = rec.cwd;
      if (!gitBranch && rec.gitBranch) gitBranch = rec.gitBranch;
      if (!version && rec.version) version = rec.version;
    }

    // Extract model from assistant messages
    if (rec.type === 'assistant' && rec.message) {
      if (!model && rec.message.model) {
        model = rec.message.model;
      }

      // Collect assistant text responses
      if (rec.message.content && Array.isArray(rec.message.content)) {
        for (const block of rec.message.content) {
          if (block.type === 'text' && block.text) {
            assistantTexts.push(block.text);
          }
        }
      }
    }
  }

  // Derive topic from first meaningful user messages
  const meaningfulMessages = userMessages.filter(m =>
    m.length > 15 &&
    !m.includes('<command-message>') &&
    !m.includes('<task-notification>') &&
    !m.includes('standby') &&
    !m.startsWith('cd ')
  );

  return {
    sessionId: fileName.replace('.jsonl', ''),
    fileName,
    firstTimestamp,
    lastTimestamp,
    date: firstTimestamp ? firstTimestamp.split('T')[0] : null,
    model: mapModel(model),
    rawModel: model,
    exchangeCount,
    isAutoSummary,
    cwd,
    gitBranch,
    version,
    firstUserMessages: meaningfulMessages.slice(0, 3).map(m => m.slice(0, 500)),
    firstAssistantTexts: assistantTexts.slice(0, 3).map(t => t.slice(0, 500)),
    fileSizeBytes: statSync(join(projectDir, fileName)).size,
  };
}

// Scan directory for JSONL files
const files = readdirSync(projectDir).filter(f =>
  f.endsWith('.jsonl') && !f.startsWith('agent-')
);

const sessions = [];

for (const file of files) {
  try {
    const records = parseJSONL(join(projectDir, file));
    const meta = extractSessionMeta(records, file);

    // Filter criteria:
    // 1. Skip auto-summaries (Haiku generating conversation summaries)
    // 2. Skip tiny sessions with < 3 exchanges (likely false starts)
    // 3. Must have a date
    if (meta.isAutoSummary) continue;
    if (meta.exchangeCount < 3) continue;
    if (!meta.date) continue;

    sessions.push(meta);
  } catch (err) {
    console.error(`Error parsing ${file}: ${err.message}`);
  }
}

// Sort by date
sessions.sort((a, b) => (a.firstTimestamp || '').localeCompare(b.firstTimestamp || ''));

console.log(JSON.stringify(sessions, null, 2));