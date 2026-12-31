#!/usr/bin/env node
/**
 * repair.mjs (v3) Multi-repo .aichats reconstruction engine.
 *
 * Walks ~/.claude/projects/ (all projects, top-level plus nested), parses every
 * real session, ROUTES each to the correct git repo by the DELIVERABLE files it
 * touched (not the lossy folder name), dedups by session UUID (across all repos and
 * in-run), writes baseline --00.md summaries, and MERGES each repo's INDEX.md
 * non-destructively.
 *
 * Default = DRY RUN (plan only, no writes). Pass --apply to write.
 *
 * Flags:
 *   --apply            write the plan (folders, --00.md, merged INDEX.md)
 *   --repo <path>      scope to one repo (back-compat single-repo mode)
 *   --rehome-orphans   fold .aichats dumps from non-git dirs into real repos
 *   --commit           after writing, git add .aichats and commit per repo (local only)
 *   --json             machine-readable plan
 *   --min-exch N       minimum real human turns to count a session (default 3)
 *   --projects <dir>   override projects root (default ~/.claude/projects)
 *
 * Cross-platform: pure Node, OS-aware path handling. Works on Windows and Linux/WSL.
 */
import {
  readFileSync, readdirSync, statSync, existsSync, mkdirSync, writeFileSync,
  copyFileSync, cpSync, renameSync,
} from 'fs';
import { join, dirname, basename, relative } from 'path';
import os from 'os';
import { execSync } from 'child_process';

const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const argv = process.argv.slice(2);
const getArg = (n, d = null) => {
  const i = argv.indexOf(n);
  if (i < 0) return d;
  const v = argv[i + 1];
  return (v == null || v.startsWith('--')) ? d : v;
};
const minExchRaw = Number.parseInt(getArg('--min-exch', '3'), 10);
const opt = {
  apply: argv.includes('--apply'),
  json: argv.includes('--json'),
  rehome: argv.includes('--rehome-orphans'),
  commit: argv.includes('--commit'),
  repo: getArg('--repo'),
  minExch: Number.isFinite(minExchRaw) ? minExchRaw : 3,
  projects: getArg('--projects', join(HOME, '.claude', 'projects')),
};
const CLAUDE_DIR = join(HOME, '.claude');
const UNROUTED_DIR = join(CLAUDE_DIR, '.ai-chats-unrouted');
const README_SRC = join(CLAUDE_DIR, '.aichats', 'README.md');
const AUTO_START = '<!-- ai-chats:auto:start -->';
const AUTO_END = '<!-- ai-chats:auto:end -->';
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').split('T').join('-').slice(0, 19);
const today = () => new Date().toISOString().split('T')[0];

// ---------- model normalization ----------
const MODEL_MAP = {
  'claude-opus-4-8': 'Opus-4.8', 'claude-opus-4-7': 'Opus-4.7', 'claude-opus-4-6': 'Opus-4.6', 'claude-opus-4-5': 'Opus-4.5',
  'claude-sonnet-4-6': 'Sonnet-4.6', 'claude-sonnet-4-5': 'Sonnet-4.5', 'claude-3-5-sonnet': 'Sonnet-3.5',
  'claude-haiku-4-5': 'Haiku-4.5', 'claude-fable-5': 'Fable-5', 'claude-3-opus': 'Opus-3',
};
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
function normalizeModel(raw) {
  if (!raw) return 'Unknown';
  let k = String(raw).replace(/\[1m\]$/, '').replace(/-\d{8}$/, '');
  if (MODEL_MAP[k]) return MODEL_MAP[k];
  let m = k.match(/^claude-([a-z]+)-(\d+)-(\d+)/); if (m) return `${cap(m[1])}-${m[2]}.${m[3]}`;
  m = k.match(/^claude-([a-z]+)-(\d+)/); if (m) return `${cap(m[1])}-${m[2]}`;
  return raw;
}

// ---------- platform-aware foreign-path detection ----------
function isForeignPath(p) {
  if (!p) return true;
  const looksWin = /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.includes('\\');
  const looksPosix = p.startsWith('/');
  return IS_WIN ? (looksPosix && !looksWin) : looksWin;
}
// separator-agnostic basename: works for native AND foreign (other-OS) paths
const baseOf = p => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop();

// ---------- git-root resolution (walk-up, worktree-aware, cached) ----------
const gitRootCache = new Map();
function resolveGitDir(cur) {
  const dotgit = join(cur, '.git');
  let st; try { st = statSync(dotgit); } catch { return null; }
  if (st.isDirectory()) return cur;
  if (st.isFile()) {
    // worktree or submodule: .git is a pointer file
    let txt = ''; try { txt = readFileSync(dotgit, 'utf8'); } catch {}
    const m = txt.match(/gitdir:\s*(.+)\s*$/m);
    if (m) {
      const wm = m[1].trim().replace(/\\/g, '/').match(/^(.*)\/\.git\/worktrees\//);
      if (wm) return wm[1];   // linked worktree -> main repo root
    }
    return cur;               // submodule (own repo) or unresolved
  }
  return null;
}
function gitRootOf(p) {
  if (isForeignPath(p)) return null;
  let dir = p;
  try { if (existsSync(dir) && statSync(dir).isFile()) dir = dirname(dir); } catch {}
  const chain = []; let cur = dir;
  while (cur && cur.length > 1) {
    if (gitRootCache.has(cur)) { const r = gitRootCache.get(cur); chain.forEach(c => gitRootCache.set(c, r)); return r; }
    chain.push(cur);
    const root = resolveGitDir(cur);
    if (root) { chain.forEach(c => gitRootCache.set(c, root)); return root; }
    const parent = dirname(cur); if (parent === cur) break; cur = parent;
  }
  chain.forEach(c => gitRootCache.set(c, null));
  return null;
}

// ---------- path classification ----------
function classifyPath(p) {
  if (!p) return null;
  if (isForeignPath(p)) return { root: null, kind: 'foreign', raw: p };
  if (p === CLAUDE_DIR || p.startsWith(CLAUDE_DIR + '/')) {
    const g = gitRootOf(p);
    return { root: g || CLAUDE_DIR, kind: g ? 'git' : 'claude-config', raw: p };
  }
  if (p.startsWith('/tmp/') || p.startsWith(os.tmpdir())) return { root: null, kind: 'temp', raw: p };
  const g = gitRootOf(p);
  return g ? { root: g, kind: 'git', raw: p } : { root: null, kind: 'no-repo', raw: p };
}

// ---------- deliverable vs ambient (bookkeeping) writes ----------
// Ambient = session docs + loop/CI bookkeeping + edits to your own Claude config.
// These happen on nearly every session and must NOT decide which repo a session belongs to.
const AMBIENT_RE = [
  /\/\.aichats\//,
  /\/(RESUME|HANDOFF|handoff)\.md$/,
  /\/INDEX\.md$/,
  /\/\.planning\/loop-state\.md$/,
  /\/\.claude\/hooks\//,
  /\/\.claude\/docs\/[^/]+\.md$/,
  /\/\.claude\/CLAUDE\.md$/,
  /\/\.claude\/projects\/[^/]+\/memory\//,
];
const isAmbientWrite = p => AMBIENT_RE.some(re => re.test(String(p).replace(/\\/g, '/')));

// ---------- discovery ----------
function findSessionFiles(root) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let ents; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.isDirectory()) { if (e.name === 'subagents') continue; walk(join(dir, e.name), depth + 1); }
      else if (e.name.endsWith('.jsonl') && !e.name.startsWith('agent-')) out.push(join(dir, e.name));
    }
  };
  walk(root, 0);
  return out;
}

// ---------- boilerplate filters ----------
const BOILER = [
  '<command-name>', '<command-message>', '<command-args>', '<local-command',
  '<task-notification>', '<system-reminder>', 'Caveat: The messages below',
  'DO NOT respond to these messages', 'Please write a concise, factual summary',
  'This session is being continued from a previous', 'Base directory for this skill',
  'ARGUMENTS:', 'When using the Agent tool', 'Launching skill:',
];
const isBoiler = t => BOILER.some(b => t.includes(b));
const deCommand = t => t.replace(/^\s*\/[\w:-]+\s*(--)?\s*/, '').trim();

// ---------- per-session parse (single pass) ----------
function parseSession(file) {
  let content; try { content = readFileSync(file, 'utf8'); } catch { return null; }
  const lines = content.split('\n');
  const cwds = new Set(), branches = new Set(), writePaths = new Set(), readPaths = new Set(), bashCds = new Set();
  let model = null, firstTs = null, lastTs = null, turns = 0, isAutoSummary = false;
  const userMsgs = [], asstTexts = [];
  for (const line of lines) {
    if (!line) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.timestamp) { if (!firstTs) firstTs = o.timestamp; lastTs = o.timestamp; }
    if (o.cwd) cwds.add(o.cwd);
    if (o.gitBranch) branches.add(o.gitBranch);
    if (o.type === 'user' && o.message) {
      const arr = o.message.content;
      const toolResultOnly = Array.isArray(arr) && arr.length > 0 && arr.every(b => b && b.type === 'tool_result');
      if (typeof arr === 'string') {
        if (arr.includes('Please write a concise, factual summary')) isAutoSummary = true;
        if (arr.length > 5 && !arr.startsWith('[')) userMsgs.push(arr);
        turns++;
      } else if (Array.isArray(arr)) {
        for (const it of arr) if (it && it.type === 'text' && it.text) userMsgs.push(it.text);
        if (!toolResultOnly) turns++;   // count real human turns, not tool-result wrappers
      }
    }
    if (o.type === 'assistant' && o.message) {
      if (!model && o.message.model) model = o.message.model;
      if (Array.isArray(o.message.content)) for (const b of o.message.content) {
        if (b.type === 'text' && b.text) asstTexts.push(b.text);
        if (b.type === 'tool_use' && b.input) {
          if (['Edit', 'Write', 'NotebookEdit', 'MultiEdit'].includes(b.name)) {
            const fp = b.input.file_path || b.input.notebook_path; if (fp) writePaths.add(fp);
          } else if (b.name === 'Read') { const fp = b.input.file_path; if (fp) readPaths.add(fp); }
          if (b.name === 'Bash' && typeof b.input.command === 'string') {
            const m = b.input.command.match(/\bcd\s+("[^"]+"|'[^']+'|[^\s;&|]+)/);
            if (m) bashCds.add(m[1].replace(/^["']|["']$/g, ''));
          }
        }
      }
    }
  }
  const meaningful = userMsgs.map(deCommand).filter(m => m.length > 15 && !isBoiler(m) && !m.startsWith('cd '));
  const synthetic = model === '<synthetic>' || file.replace(/\\/g, '/').includes('claude-mem');
  return {
    file, sessionId: basename(file, '.jsonl'),
    date: firstTs ? firstTs.split('T')[0] : null, firstTs, lastTs,
    model: normalizeModel(model), rawModel: model, turns, isAutoSummary, synthetic,
    cwds: [...cwds], branches: [...branches],
    writePaths: [...writePaths], readPaths: [...readPaths], bashCds: [...bashCds],
    topics: meaningful.slice(0, 5).map(m => m.replace(/\s+/g, ' ').trim().slice(0, 400)),
    asstSeed: (asstTexts.find(t => t.length > 40) || '').replace(/\s+/g, ' ').slice(0, 300),
  };
}

// ---------- local repo index (basename -> roots) for cross-machine rescue ----------
const LOCAL_REPO_INDEX = (() => {
  const idx = new Map();
  const add = root => { const b = baseOf(root); if (!idx.has(b)) idx.set(b, []); if (!idx.get(b).includes(root)) idx.get(b).push(root); };
  const scan = (dir, depth) => {
    if (depth > 4) return;
    let ents; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (ents.some(e => e.name === '.git')) add(dir);
    for (const e of ents) if (e.isDirectory() && e.name !== '.git' && e.name !== 'node_modules' && !e.name.startsWith('.')) scan(join(dir, e.name), depth + 1);
  };
  scan(join(HOME, 'src'), 0);
  for (const d of [CLAUDE_DIR, join(CLAUDE_DIR, 'skills')]) if (existsSync(join(d, '.git'))) add(d);
  return idx;
})();
function basenameRescue(cwds) {
  for (const c of [...cwds].sort((a, b) => b.length - a.length)) {
    const hit = LOCAL_REPO_INDEX.get(baseOf(c));
    if (hit && hit.length === 1) return { root: hit[0], bn: baseOf(c) };
  }
  return null;
}

// ---------- routing ----------
const bareWorkspaceParent = p => p && !gitRootOf(p) && !p.startsWith(CLAUDE_DIR);
function routeSession(s) {
  const votes = new Map();              // routeKey -> {total, deliverable, kind}
  const bump = (key, w, deliverable, kind) => {
    if (!votes.has(key)) votes.set(key, { total: 0, deliverable: 0, kind });
    const v = votes.get(key); v.total += w; if (deliverable) v.deliverable += w;
  };
  const add = (p, w, isWrite) => {
    const c = classifyPath(p); if (!c) return;
    const deliverable = isWrite && !isAmbientWrite(p);
    const key = c.root || `UNROUTED:${c.kind}`;
    bump(key, deliverable ? w : (isWrite ? 0.15 : w), deliverable, c.kind);
  };
  for (const p of s.writePaths) add(p, 3, true);
  for (const p of s.bashCds) add(p, 2, false);
  for (const p of s.cwds) add(p, bareWorkspaceParent(p) ? 0.2 : 1.5, false);
  for (const p of s.readPaths) add(p, 0.3, false);

  const routed = [...votes.entries()].filter(([k]) => !k.startsWith('UNROUTED'))
    .map(([root, v]) => ({ root, ...v }))
    .sort((a, b) => (b.deliverable - a.deliverable) || (b.total - a.total));

  let target, kind, reason, weight = 0;
  const best = routed[0], second = routed[1];
  const thinTie = best && best.deliverable === 0 && second && (best.total - second.total) <= 1.0;
  if (best && !thinTie) {
    target = best.root; kind = best.kind; weight = best.total;
    reason = best.deliverable > 0
      ? `deliverable writes (w ${best.deliverable.toFixed(1)})`
      : `cwd/activity (w ${best.total.toFixed(1)}, no deliverable writes)`;
  } else {
    const rescue = basenameRescue(s.cwds);
    if (rescue) { target = rescue.root; kind = 'git'; reason = `cross-machine basename match (${rescue.bn})`; }
    else {
      const cwd = s.cwds[0] || 'unknown';
      target = join(UNROUTED_DIR, slug(cwd.replace(/[\\/:]/g, '-')) || 'unknown');
      kind = 'unrouted';
      reason = thinTie ? `thin tie, no deliverable work (${best.root && baseOf(best.root)} vs ${second && baseOf(second.root)})` : `no routable repo (cwds: ${s.cwds.join(', ') || 'none'})`;
    }
  }
  const secondary = routed.filter(r => r.root !== target && (r.deliverable > 0 || r.total >= Math.max(2, weight * 0.34))).map(r => r.root).slice(0, 4);
  return { target, kind, reason, secondary, weight };
}

// ---------- slug / topic ----------
const STOP = new Set(('the a an and or of to for in on with this that lets let me we i you it is are be do go just please can could would now then here there what how why our your my').split(' '));
function slug(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)
    .filter(w => w && !STOP.has(w)).slice(0, 3).join('-').slice(0, 40) || '';
}
function topicSlug(s) { for (const t of s.topics) { const sl = slug(t); if (sl && sl.length >= 4) return sl; } return 'session'; }

// ---------- global UUID index (dedup safety net across all repos) ----------
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const GLOBAL_UUID = new Map();   // uuid -> repoRoot
const scannedRoots = new Set();
function indexRepoUuids(repoRoot) {
  if (scannedRoots.has(repoRoot)) return;
  scannedRoots.add(repoRoot);
  const aiDir = join(repoRoot, '.aichats');
  const walk = (d, depth) => {
    if (depth > 2) return;
    let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.isDirectory()) walk(join(d, e.name), depth + 1);
      else if (e.name.endsWith('.md')) {
        let sz = 0; try { sz = statSync(join(d, e.name)).size; } catch {}
        if (!e.name.includes('--00') && sz > 65536) continue;   // skip big verbatim exchange files
        let txt; try { txt = readFileSync(join(d, e.name), 'utf8'); } catch { continue; }
        const m = txt.match(UUID_RE); if (m) m.forEach(u => { const k = u.toLowerCase(); if (!GLOBAL_UUID.has(k)) GLOBAL_UUID.set(k, repoRoot); });
      }
    }
  };
  if (existsSync(aiDir)) walk(aiDir, 0);
}
function buildGlobalUuidIndex() {
  const roots = new Set([CLAUDE_DIR, join(CLAUDE_DIR, 'skills')]);
  // quarantine layout is UNROUTED_DIR/<slug>/.aichats/, so each slug dir is its own root
  try { for (const e of readdirSync(UNROUTED_DIR, { withFileTypes: true })) if (e.isDirectory()) roots.add(join(UNROUTED_DIR, e.name)); } catch {}
  for (const arr of LOCAL_REPO_INDEX.values()) for (const r of arr) roots.add(r);
  for (const r of roots) indexRepoUuids(r);
}

// ---------- orphan detection ----------
function detectOrphans() {
  const found = [];
  for (const base of [join(HOME, 'src'), HOME]) {
    const ai = join(base, '.aichats');
    if (existsSync(ai) && !gitRootOf(base) && base !== CLAUDE_DIR) {
      let n = 0; try { n = readdirSync(ai, { withFileTypes: true }).filter(e => e.isDirectory()).length; } catch {}
      found.push({ dir: ai, base, sessionFolders: n });
    }
  }
  return found;
}

// ================= MAIN =================
const projectDirs = readdirSync(opt.projects, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => join(opt.projects, e.name));
let files = []; for (const pd of projectDirs) files.push(...findSessionFiles(pd));

const sessions = [];
for (const f of files) {
  const s = parseSession(f);
  if (!s || !s.date || s.isAutoSummary || s.synthetic) continue;
  if (s.turns < opt.minExch) continue;
  sessions.push(s);
}
sessions.sort((a, b) => (a.firstTs || '').localeCompare(b.firstTs || ''));

buildGlobalUuidIndex();

// route + dedup (across all repos + in-run)
const plan = []; const plannedUuids = new Set();
for (const s of sessions) {
  const id = s.sessionId.toLowerCase();
  if (plannedUuids.has(id)) continue;           // in-run dedup
  const route = routeSession(s);
  if (opt.repo && route.target !== opt.repo) continue;
  if (route.kind !== 'unrouted') indexRepoUuids(route.target);   // lazily dedup against the actual target
  let status = 'create';
  if (GLOBAL_UUID.has(id)) status = `skip (documented in ${baseOf(GLOBAL_UUID.get(id))})`;
  if (status === 'create') plannedUuids.add(id);
  plan.push({ s, route, status });
}

// ---------- report ----------
const byRepo = new Map();
for (const p of plan) {
  if (!byRepo.has(p.route.target)) byRepo.set(p.route.target, { create: [], skip: [], kind: p.route.kind });
  (p.status.startsWith('skip') ? byRepo.get(p.route.target).skip : byRepo.get(p.route.target).create).push(p);
}
const orphans = detectOrphans();
const tilde = s => String(s).replace(HOME, '~');

if (opt.json) {
  console.log(JSON.stringify({
    totals: { sessions: sessions.length, create: plan.filter(p => p.status === 'create').length, skip: plan.filter(p => p.status.startsWith('skip')).length, repos: byRepo.size },
    repos: [...byRepo.entries()].map(([root, v]) => ({ root, kind: v.kind, create: v.create.length, skip: v.skip.length,
      newSessions: v.create.map(p => ({ id: p.s.sessionId, date: p.s.date, model: p.s.model, turns: p.s.turns, topic: topicSlug(p.s), reason: p.route.reason, secondary: p.route.secondary })) })),
    orphans,
  }, null, 2));
} else {
  console.log(`\n=== .aichats repair ${opt.apply ? 'APPLY' : 'DRY RUN (plan only)'} ===`);
  console.log(`Sessions: ${sessions.length}  |  repos targeted: ${byRepo.size}  |  create: ${plan.filter(p => p.status === 'create').length}  |  already documented: ${plan.filter(p => p.status.startsWith('skip')).length}\n`);
  for (const [root, v] of [...byRepo.entries()].sort((a, b) => b[1].create.length - a[1].create.length)) {
    if (v.create.length === 0 && !opt.repo) continue;
    const label = v.kind === 'unrouted' ? `[UNROUTED] ${tilde(root)}` : `${tilde(root)} [${v.kind}]`;
    console.log(`${label}  (+${v.create.length} new, ${v.skip.length} existing)`);
    for (const p of v.create.slice(0, 6)) {
      const sec = p.route.secondary.length ? `  also: ${p.route.secondary.map(r => baseOf(r)).join(', ')}` : '';
      console.log(`     - ${p.s.date}  ${p.s.model.padEnd(10)} ${String(p.s.turns).padStart(3)}t  ${topicSlug(p.s)}${sec}`);
    }
    if (v.create.length > 6) console.log(`     ... +${v.create.length - 6} more`);
  }
  if (orphans.length) {
    console.log(`\nOrphaned .aichats dumps (in NON-git dirs, never committed/synced):`);
    for (const o of orphans) console.log(`     - ${tilde(o.dir)}  (${o.sessionFolders} folders)  ${opt.rehome ? '' : 'use --rehome-orphans'}`);
  }
  const un = [...byRepo.entries()].filter(([, v]) => v.kind === 'unrouted').reduce((a, [, v]) => a + v.create.length, 0);
  if (un) console.log(`\n${un} session(s) had no routable repo; they land under ${tilde(UNROUTED_DIR)}/ if applied.`);
  if (!opt.apply) console.log(`\nReview the plan above, then re-run with --apply to write.`);
}

// ---------- summary rendering ----------
function renderSummary(s, route, repoRoot) {
  const inRepo = s.writePaths.filter(p => { const c = classifyPath(p); return c && c.root === repoRoot && !isAmbientWrite(p); });
  const rel = p => { try { return relative(repoRoot, p); } catch { return tilde(p); } };
  const topics = s.topics.length ? s.topics.map(t => `- ${t}`).join('\n') : '- (no plain-language messages captured)';
  const files = inRepo.length ? inRepo.slice(0, 30).map(p => `- \`${rel(p)}\``).join('\n') : '- (no deliverable file writes recorded in this repo)';
  const sec = route.secondary.length ? `\n## Also Touched (other repos)\n${route.secondary.map(r => `- \`${tilde(r)}\``).join('\n')}\n` : '';
  // reconstructed logs may quote Windows/PowerShell/C: paths from the original session; exempt from the cross-platform lint
  return `<!-- cross-platform-lint: ignore-file -->
# AI Chat Session: ${topicSlug(s).replace(/-/g, ' ')}
- **Date:** ${s.date}
- **Model:** ${s.model}
- **Tool:** Claude Code
- **Project:** ${baseOf(repoRoot)}
- **Session ID:** ${s.sessionId}
- **Turns:** ${s.turns}
- **Branch(es):** ${s.branches.join(', ') || 'n/a'}
- **Reconstructed:** Yes, created by /spl-aichats repair from conversation logs (routed by files-touched)

## Summary
${s.asstSeed || 'Reconstructed from conversation log; see Key Topics below.'}

## Key Topics Discussed
${topics}

## Files Touched (this repo)
${files}
${sec}
## Source
- **Raw conversation log:** \`${tilde(s.file)}\`
- **Routing:** ${route.reason}
- **Reconstructed by:** /spl-aichats repair
`;
}

// ---------- INDEX.md merge (non-destructive) ----------
function buildAutoBlock(aiDir) {
  let folders = [];
  try { folders = readdirSync(aiDir, { withFileTypes: true }).filter(e => e.isDirectory() && /^\d{4}-\d{2}-\d{2}(-.*)?$/.test(e.name)).map(e => e.name); } catch {}
  folders.sort().reverse();
  const entries = folders.map(f => {
    let model = 'Unknown', summary = 'Session documentation', count = 0, reconstructed = false;
    try {
      const inner = readdirSync(join(aiDir, f)).filter(x => x.endsWith('.md'));
      count = inner.length;
      const zero = inner.find(x => x.includes('--00.md')) || inner[0];
      if (zero) {
        model = zero.replace(/--\d+\.md$/, '').replace('.md', '') || 'Unknown';
        const txt = readFileSync(join(aiDir, f, zero), 'utf8');
        if (/Reconstructed:\*\*\s*Yes/.test(txt)) reconstructed = true;
        const sm = txt.split('## Summary')[1];
        if (sm) { const ln = sm.split('\n').map(x => x.trim()).find(Boolean); if (ln) summary = ln.slice(0, 160); }
      }
    } catch {}
    return `### ${f} ([${model}])\n- ${summary}\n- Status: ${reconstructed ? 'Reconstructed' : 'Complete'} | Files: ${count}`;
  });
  return `${AUTO_START}\n\n# AI-Chats Index\n\n**Last Updated:** ${today()}\n\n## Sessions\n\n${entries.join('\n\n')}\n\n${AUTO_END}`;
}
function mergeIndex(repoRoot) {
  const aiDir = join(repoRoot, '.aichats');
  const indexPath = join(aiDir, 'INDEX.md');
  const block = buildAutoBlock(aiDir);
  if (!existsSync(indexPath)) { writeFileSync(indexPath, block + '\n'); return; }
  const prev = readFileSync(indexPath, 'utf8');
  // back up before any change (global destructive-action guardrail)
  const arch = join(aiDir, '.archive'); try { mkdirSync(arch, { recursive: true }); } catch {}
  try { writeFileSync(join(arch, `INDEX.${stamp()}.md`), prev); } catch {}
  let next;
  if (prev.includes(AUTO_START) && prev.includes(AUTO_END)) {
    next = prev.replace(new RegExp(`${AUTO_START}[\\s\\S]*?${AUTO_END}`), block);
  } else {
    // legacy / hand-curated index: preserve it verbatim, append the auto block
    next = prev.replace(/\s*$/, '') + `\n\n---\n\n${block}\n`;
  }
  writeFileSync(indexPath, next);
}

// ---------- apply (main create; skipped in rehome-only mode) ----------
if (opt.apply && !opt.rehome) {
  let created = 0; const touched = new Set(); const seqCache = new Map();
  const seqFor = (repoRoot, date) => {
    const key = `${repoRoot}|${date}`;
    if (seqCache.has(key)) { const n = seqCache.get(key) + 1; seqCache.set(key, n); return n; }
    let max = 0; const ai = join(repoRoot, '.aichats');
    try { for (const e of readdirSync(ai)) { const m = e.match(new RegExp('^' + date + '-(\\d{2,})-')); if (m) max = Math.max(max, parseInt(m[1], 10)); } } catch {}
    seqCache.set(key, max + 1); return max + 1;
  };
  for (const p of plan) {
    if (p.status !== 'create') continue;
    const repoRoot = p.route.target;
    const aiDir = join(repoRoot, '.aichats');
    try { mkdirSync(aiDir, { recursive: true }); } catch (e) { console.error('mkdir fail', aiDir, e.message); continue; }
    // seed README.md for brand-new .aichats dirs
    const readmeDst = join(aiDir, 'README.md');
    if (!existsSync(readmeDst) && existsSync(README_SRC)) { try { copyFileSync(README_SRC, readmeDst); } catch {} }
    const nn = String(seqFor(repoRoot, p.s.date)).padStart(2, '0');
    const folder = join(aiDir, `${p.s.date}-${nn}-${topicSlug(p.s)}`);
    try { mkdirSync(folder, { recursive: true }); } catch (e) { console.error('mkdir fail', folder, e.message); continue; }
    writeFileSync(join(folder, `${p.s.model}--00.md`), renderSummary(p.s, p.route, repoRoot));
    created++; touched.add(repoRoot);
  }
  for (const repoRoot of touched) mergeIndex(repoRoot);

  // optional local commit (only .aichats, never sweeps unrelated changes)
  let committed = 0;
  if (opt.commit) {
    for (const repoRoot of touched) {
      if (!gitRootOf(repoRoot)) continue;
      try {
        execSync(`git -C "${repoRoot}" add .aichats`, { stdio: 'ignore' });
        execSync(`git -C "${repoRoot}" commit -m "docs(ai-chats): reconstruct session history via /spl-aichats repair" -q`, { stdio: 'ignore' });
        committed++;
      } catch {}
    }
  }
  console.log(`\nApplied: ${created} summaries written across ${touched.size} repos. Indexes merged (prior INDEX.md backed up to .aichats/.archive/).`);
  if (opt.commit) console.log(`Committed .aichats in ${committed} repos (local only; push when ready).`);
  else console.log(`Not committed. Re-run with --commit to commit .aichats per repo, or commit/push manually.`);
}

// ---------- rehome orphans ----------
if (opt.rehome && orphans.length) {
  // map every parsed session UUID -> its route target
  const routeByUuid = new Map();
  for (const s of sessions) routeByUuid.set(s.sessionId.toLowerCase(), routeSession(s));
  const backupRoot = join(CLAUDE_DIR, '.ai-chats-orphan-backups', stamp());
  let moved = 0, left = 0;
  for (const o of orphans) {
    if (opt.apply) { try { cpSync(o.dir, join(backupRoot, baseOf(o.base)), { recursive: true }); } catch {} }
    let folders = []; try { folders = readdirSync(o.dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch {}
    for (const f of folders) {
      const src = join(o.dir, f);
      let uuid = null;
      try { for (const x of readdirSync(src)) { if (x.endsWith('.md')) { const m = readFileSync(join(src, x), 'utf8').match(UUID_RE); if (m) { uuid = m[0].toLowerCase(); break; } } } } catch {}
      if (uuid && GLOBAL_UUID.has(uuid)) { console.log(`  skip (already documented in ${baseOf(GLOBAL_UUID.get(uuid))}): ${f}`); left++; continue; }
      const route = uuid && routeByUuid.get(uuid);
      if (!route || route.kind === 'unrouted' || !gitRootOf(route.target)) { left++; continue; }
      indexRepoUuids(route.target);
      const destAi = join(route.target, '.aichats');
      const dest = join(destAi, f);
      console.log(`  rehome: ${tilde(src)}  ->  ${tilde(dest)}`);
      if (opt.apply) {
        try { mkdirSync(destAi, { recursive: true }); if (!existsSync(dest)) renameSync(src, dest); mergeIndex(route.target); moved++; } catch (e) { console.error('rehome fail', f, e.message); }
      } else moved++;
    }
  }
  console.log(`\nRehome ${opt.apply ? 'done' : 'plan'}: ${moved} folders ${opt.apply ? 'moved' : 'to move'}, ${left} could not be matched to a repo (left in place).${opt.apply ? ` Backup: ${tilde(backupRoot)}` : ''}`);
}
