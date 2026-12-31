#!/usr/bin/env node
/**
 * repair.mjs (v4) .aichats reconstruction engine for all your repos at once.
 *
 * Walks ~/.claude/projects/ (all projects, top-level plus nested), parses every
 * real chat, and ROUTES each one to the git repo it did its work in: files written
 * (subagent logs included) and git commits first, then cd targets, then the start
 * folder. A chat with no clear repo is filed under the repo it was started in.
 * A chat that already has a record (its Session ID is on a record, or the chat
 * wrote the record itself, with a file edit or a shell command) is never written
 * twice; a record that sits in another repo than the work is reported as misfiled.
 * So is a record whose log is gone, when it sits in a folder repo (see isWorkspace) and its
 * own Project / Repo line names one other repo. A move is safe by refusal: when the
 * owner of a record or its target is not certain, the record stays and is listed as
 * left in place, with the reason. Writes baseline --00.md summaries and MERGES each
 * repo's INDEX.md non-destructively.
 * A write is safe by refusal too: a repo whose .aichats, .archive or INDEX.md is a link is skipped whole and listed
 * (see unsafe; the quarantine folder too), new files are built in a temp folder and renamed into place (see viaTmp),
 * and a tool call whose result was an error or a denial counts for nothing (see failedCalls). Only one --apply run
 * writes at a time (lock file ~/.claude/.aichats-repair.lock). A chat log that cannot be parsed is listed and skipped.
 *
 * Default = DRY RUN (plan only, no writes). Pass --apply to write.
 *
 * Flags:
 *   --apply            write the plan (folders, --00.md, merged INDEX.md)
 *   --move-misfiled    with --apply: move each misfiled record folder into the repo the work was in
 *                      (fixes the summary's Project line; adds a Session ID line when the summary does not name
 *                      the chat; takes the old folder out of the way in one rename (into a .moving- folder
 *                      beside it), copies it from there, puts it back on failure and removes it last, so a move that fails leaves the record as it
 *                      was, and what a failed removal leaves is never a record and never committed)
 *   --repo <path>      scope to one repo (any path inside it; resolved to the repo root); with --apply that
 *                      repo's INDEX.md is rebuilt even when nothing new was written; no record is moved in or out
 *   --rehome-orphans   fold .aichats dumps from non-git dirs into real repos (runs alone, writes no new records)
 *   --commit           after writing, commit only the paths the engine wrote or moved (local only; inside
 *                      .aichats when it is its own repo). One repo later: --apply --commit --repo <path>
 *   --json             machine-readable plan: totals, repos[].newSessions, skipped, misfiled, left, blocked, orphans
 *   --min-exch N       minimum real human turns for a chat that did no repo work (default 3)
 *   --projects <dir>   override projects root (default ~/.claude/projects)
 *
 * A chat whose last message is under 60 minutes old is skipped as still running.
 *
 * Tests: node --test assets/repair.test.mjs
 *   Each case runs this file as: HOME=<mkdtemp> node repair.mjs --projects <HOME>/.claude/projects --json
 *   Never run --apply, --commit, --move-misfiled or --rehome-orphans in a test against the real home.
 *
 * Cross-platform: pure Node, OS-aware path handling. Works on Windows and Linux/WSL.
 */
import {
  readFileSync, readdirSync, statSync, existsSync, mkdirSync, writeFileSync,
  copyFileSync, cpSync, renameSync, rmSync, rmdirSync, chmodSync, lstatSync, accessSync, mkdtempSync, realpathSync, readlinkSync, constants,
} from 'fs';
import { join, dirname, basename, relative, resolve, isAbsolute, sep } from 'path';
import os from 'os';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';

// git settings left in the shell that started this run would send every git call here to another repo
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE']) delete process.env[k];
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
  move: argv.includes('--move-misfiled'),
  repo: getArg('--repo'),
  minExch: Number.isFinite(minExchRaw) ? minExchRaw : 3,
  projects: getArg('--projects', join(HOME, '.claude', 'projects')),
};
const CLAUDE_DIR = join(HOME, '.claude');
const UNROUTED_DIR = join(CLAUDE_DIR, '.ai-chats-unrouted');
const README_SRC = join(CLAUDE_DIR, 'skills', 'spl-aichats', 'assets', 'aichats-README.md');   // optional: only there when the spl-aichats skill is installed
const AUTO_START = '<!-- ai-chats:auto:start -->';
const AUTO_END = '<!-- ai-chats:auto:end -->';
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').split('T').join('-').slice(0, 19);
const pad2 = n => String(n).padStart(2, '0');
// local calendar date, not UTC, so a chat near midnight keeps its own day
const localDate = ts => {
  const d = ts ? new Date(ts) : new Date();
  return Number.isNaN(d.getTime()) ? String(ts).split('T')[0] : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const today = () => localDate();
const LIVE_MS = 60 * 60 * 1000;                                 // a chat this fresh may still be running
const tilde = s => String(s).replace(HOME, '~');
// one safe file-name part, whatever a log holds: no slash, no "..", no control character
const namePart = s => String(s).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^\.+/, '') || 'x';
// Common secret shapes in text: a pattern check, so it can miss some. The engine never writes a match, and never moves a record that holds one.
const SECRET_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|\bsk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[a-z]-[A-Za-z0-9-]{10,}|(?:password|passwd|secret|token|api[_-]?key)["']?\s*[=:]\s*["']?[^\s"'`,;$<[{(][^\s"'`,;]{11,}/gi;
const scrub = s => String(s).replace(SECRET_RE, '[removed: looks like a secret]');
const HOLDS_SECRET = 'a file in it looks like it holds a secret';
const holdsSecret = d => { try { return readdirSync(d, { withFileTypes: true }).some(e => { const p = join(d, e.name); if (e.isDirectory()) return holdsSecret(p); try { return e.isFile() && readFileSync(p, 'utf8').search(SECRET_RE) >= 0; } catch { return false; } }); } catch { return false; } };
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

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
  return String(raw);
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
  if (baseOf(cur) === '.aichats') return null;   // .aichats can be its own repo but is never a project root: walk on
  const dotgit = join(cur, '.git');
  let st; try { st = statSync(dotgit); } catch { return null; }
  if (st.isDirectory()) return existsSync(join(dotgit, 'HEAD')) ? cur : null;   // an empty folder named .git is not a repo
  if (st.isFile()) {
    // worktree or submodule: .git is a pointer file
    let txt = ''; try { txt = readFileSync(dotgit, 'utf8'); } catch {}
    const m = txt.match(/gitdir:\s*(.+)\s*$/m);
    if (m) {
      const wm = m[1].trim().replace(/\\/g, '/').match(/^(.*)\/\.git\/worktrees\//);
      if (wm) return resolve(wm[1]);   // linked worktree -> main repo root, in this OS's own path form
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
  // temp paths never vote; a throwaway HOME under the temp folder (the tests) still does
  if (!(p === HOME || p.startsWith(HOME + sep)) && (p.startsWith('/tmp/') || p.startsWith(os.tmpdir()))) return { root: null, kind: 'temp', raw: p };
  const w = goneWorktreeRepo(p);
  if (w) return { root: w, kind: 'git', raw: p };
  const g = gitRootOf(p);
  if (g && ignoredBy(g, p)) return { root: null, kind: 'no-repo', raw: p };
  return g ? { root: g, kind: 'git', raw: p } : { root: null, kind: 'no-repo', raw: p };
}
// A root does not own a path it git-ignores. When ~/src is itself a repo that ignores every folder in it, a
// deleted repo or worktree under ~/src must not count as work in ~/src. Asked once per first path segment.
const ignoreCache = new Map();
const gitIgnores = (root, seg) => {
  const key = root + '\n' + seg;
  if (!ignoreCache.has(key)) {
    let ignored = false;
    try { execFileSync('git', ['-C', root, 'check-ignore', '-q', '--', seg], { stdio: 'ignore' }); ignored = true; } catch {}
    ignoreCache.set(key, ignored);
  }
  return ignoreCache.get(key);
};
function ignoredBy(root, p) {
  const rel = relative(root, p);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false;   // the root itself, or a live linked worktree outside it
  if (!gitIgnores(root, rel.split(/[\\/]/)[0])) return false;
  // a linked worktree inside the root is the repo's own work even when its folder is ignored:
  // removed (.claude/worktrees/<name>, where Claude Code puts them) or live (a .git pointer file on the way up)
  if (/^\.claude[\\/]worktrees[\\/]/.test(rel)) return false;
  for (let d = p; d.length > root.length; d = dirname(d)) if (existsSync(join(d, '.git'))) return false;
  return true;
}
// A task worktree removed after merge, .../.worktrees/<repo>-<task>: credit the repo it was named after
// (longest repo name that is a prefix of the folder name plus a dash), only when exactly one repo has that name.
const goneCache = new Map();
function goneWorktreeRepo(p) {
  const m = String(p).match(/^(.*[\\/]\.worktrees[\\/])([^\\/]+)/);
  if (!m) return null;
  const key = m[1] + m[2];
  if (!goneCache.has(key)) {
    let best = null;
    if (!existsSync(key)) for (const [bn, roots] of LOCAL_REPO_INDEX) if (m[2].startsWith(bn + '-') && (!best || bn.length > best.bn.length)) best = { bn, roots };
    goneCache.set(key, best && best.roots.length === 1 ? best.roots[0] : null);
  }
  return goneCache.get(key);
}

// ---------- deliverable vs ambient (bookkeeping) writes ----------
// Ambient = session docs, plan files, memory files and edits to your own CLAUDE.md.
// These happen on nearly every session and must NOT decide which repo a session belongs to.
const AMBIENT_RE = [
  /\/\.aichats\//,
  /\/(RESUME|HANDOFF|handoff)\.md$/,
  /\/INDEX\.md$/,
  /\/\.claude\/plans\//,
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
  'Another Claude session sent a message', '<teammate-message', '<agent-message', 'Stop hook feedback',
  '# AFK Iteration Prompt',
];
const isBoiler = t => BOILER.some(b => t.includes(b));
const deCommand = t => t.replace(/^\s*\/[\w:-]+\s*(--)?\s*/, '').trim();

// ---------- shell parsing: where the chat went (cd, git -C) and where it committed ----------
const TOK = `("[^"]+"|'[^']+'|[^\\s;&|)]+)`;
const WORD = `(?:"[^"]*"|'[^']*'|[^\\s;&|()"'])+`;                 // one shell word, quoted parts and all
// the options of one git call, before its subcommand: -C <dir>, -c <name=value> (the value may be quoted), --flag[=value].
// A flag reads one way only (its name opens with a letter or a digit), so a long row of them is matched in one pass.
const FLAG = `\\s+(?!-[Cc]\\s)--?[A-Za-z0-9][\\w-]*(?:=${WORD})?`;
const GOPT = `((?:\\s+-[Cc]\\s+${WORD}|${FLAG})*)`;
const GOPT_RE = new RegExp(`\\s+-C\\s+(${WORD})|\\s+-c\\s+${WORD}|${FLAG}`, 'g');
const DIR_RE = new RegExp(`(?:^|[\\s;&|('"])cd\\s+${TOK}|\\bgit${GOPT}`, 'g');
const ASSIGN_RE = new RegExp(`(?:^|[\\s;&|(])([A-Za-z_]\\w*)=${TOK}`, 'g');
// "git ... commit" run as a command: not the words inside a search pattern such as pgrep 'git commit|vitest'
const COMMIT_RE = new RegExp(`(?<![\\w'"|.-])git${GOPT}\\s+commit(?=[\\s;&)'"]|$)`, 'g');
const ADD_RE = new RegExp(`\\bgit${GOPT}\\s+add\\s+([^;&|\\n]*)`, 'g');
// what follows "git ... commit" in the same simple command (up to a ; & | or line end outside quotes), and the words
// of such a text: quotes and \x are honoured, so a message is one word whatever it holds
const REST_RE = /^(?:"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[\s\S]|[^;&|\n"'\\])*/;
const ARG_RE = /(?:"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[\s\S]|[^\s;&|()"'\\])+/g;
// git commit options whose value is the next word: -m (and -am), -F, -C, -c, -t and the long forms
const VAL_OPT = /^(-[A-Za-z]*[mFCct]|--(message|file|author|date|reuse-message|reedit-message|fixup|squash|template|cleanup|trailer|pathspec-from-file))$/;
// a dated record folder the command itself makes: after mkdir, a > redirect, VAR= or Path("...")
const REC_RE = /(?:\bmkdir\s+(?:-\w+\s+)*|>>?\s*|=|\bPath\(\s*)["']?([^\s"'=()<>|;&]*\.aichats\/\d{4}-\d{2}-\d{2}-[^\s"'\/()<>|;&]+)/g;
function bashDirs(cmd, lineCwd) {
  const sets = [];   // VAR=/abs set in the same command, each with its place: a call reads the last one set before it
  // expand a leading ~ and known $VARs; resolve a relative target against the chat's folder at that log line
  const fix = (raw, base, at) => {
    const val = n => { const s = sets.findLast(v => v.n === n && v.at < at); return s ? s.v : n === 'HOME' ? HOME : null; };
    const p = raw.replace(/["']/g, '').replace(/^~(?=[\\/]|$)/, HOME).replace(/\$\{?([A-Za-z_]\w*)\}?/g, (m, n) => val(n) ?? m);
    if (!p || p === '-' || /[$*`]/.test(p)) return null;          // "cd -", a glob, or a $VAR we cannot resolve
    if (isForeignPath(p)) return p;                               // log from another OS: keep as written
    if (isAbsolute(p)) return resolve(p);
    return base && !isForeignPath(base) ? resolve(base, p) : null;
  };
  for (const m of cmd.matchAll(ASSIGN_RE)) sets.push({ n: m[1], at: m.index, v: fix(m[2], null, m.index) });
  const seen = [];
  // inside the quoted command of an ssh call: that part runs on another machine
  const remote = m => { const i = cmd.lastIndexOf('ssh ', m.index); if (i < 0) return false; const mid = cmd.slice(i, m.index); return mid.split("'").length % 2 === 0 || mid.split('"').length % 2 === 0; };
  // the folder one git call names: its -C values chained, each relative to the one before; null when it has none
  const gitC = (opts, base, at) => { let d = base, n = 0; for (const o of opts.matchAll(GOPT_RE)) if (o[1]) { d = fix(o[1], d, at); n++; } return n ? { p: d } : null; };
  // the last cd before that point, not counting one whose ( ... ) group has closed again by then
  const lastCd = at => seen.filter(d => { if (!d.cd || d.at >= at) return false; const mid = cmd.slice(d.at + 1, at); return mid.split(')').length <= mid.split('(').length; }).pop();
  const shell = at => (lastCd(at) || { p: lineCwd || null }).p;   // where the shell stands at that point of the command
  for (const m of cmd.matchAll(DIR_RE)) {
    if (remote(m)) continue;
    if (m[1]) { seen.push({ at: m.index, p: fix(m[1], shell(m.index), m.index), cd: true }); continue; }   // cd moves the shell
    const g = gitC(m[2], shell(m.index), m.index);                // git -C holds for that one git call only
    if (g) seen.push({ at: m.index, p: g.p });
  }
  const dirOf = (opts, at) => (gitC(opts, shell(at), at) || { p: shell(at) }).p;
  // redirects are not words ("> file", "2>&1", "<<EOF"), and a "# comment" ends the command
  const words = t => { let ws = [...t.replace(/\\\r?\n/g, ' ').matchAll(ARG_RE)].map(w => w[0]); const c = ws.findIndex(w => w[0] === '#'); if (c >= 0) ws = ws.slice(0, c); return ws.filter((w, i) => !/^\d*[<>]/.test(w) && !(i && /^\d*[<>]+$/.test(ws[i - 1]))).map(w => w.replace(/^["']|["']$/g, '')); };
  const isDoc = t => isAmbientWrite(`/${t}`) || isAmbientWrite(`/${t}/`);
  const recs = [];
  for (const m of cmd.matchAll(REC_RE)) { const p = fix(m[1], shell(m.index), m.index); if (p) recs.push(p); }
  // a commit belongs to its own git -C, else to the last cd before it, else to the line's folder
  const adds = [...cmd.matchAll(ADD_RE)].map(m => ({ at: m.index, dir: dirOf(m[1], m.index), toks: words(m[2]).filter(t => !t.startsWith('-')) }));
  const commits = [], lastAt = new Map(); let msgEnd = -1;
  for (const m of cmd.matchAll(COMMIT_RE)) {
    if (m.index < msgEnd || remote(m)) continue;                  // the words "git ... commit" inside the message of the commit before
    if (/(?:^|[;&|(\n])\s*(?:echo|printf)\b[^;&|\n]*$/.test(cmd.slice(0, m.index))) continue;   // the words inside an echo, not a commit
    const rest = cmd.slice(m.index + m[0].length).match(REST_RE)[0], tail = words(rest), dd = tail.indexOf('--');
    msgEnd = m.index + m[0].length + rest.length;
    if (tail.includes('--dry-run')) continue;                     // a trial run commits nothing
    const dir = dirOf(m[1], m.index);
    // The paths the commit itself names come first: the words after "--", else its plain words (not an option, not the
    // value of -m and the like; none when the message is built with $( ), a backtick or a here-doc: too clever to split).
    // Else what was staged for it: every "git add" in the same repo since the commit before it there (a "git add" in
    // another repo says nothing about this one). With -a the commit takes every changed file, whatever was staged.
    const spec = dd >= 0 ? tail.slice(dd + 1) : /\$\(|`|<</.test(rest) ? [] : tail.filter((t, i) => !t.startsWith('-') && !(i && VAL_OPT.test(tail[i - 1])));
    const all = tail.slice(0, dd < 0 ? tail.length : dd).some(t => /^(-[A-Za-z]*a[A-Za-z]*|--all)$/.test(t));
    const staged = adds.filter(a => a.dir === dir && a.at < m.index && a.at > (lastAt.get(dir) ?? -1)).flatMap(a => a.toks);
    lastAt.set(dir, m.index);
    const paths = spec.length ? spec : all ? [] : staged;
    if (paths.length && paths.every(isDoc)) continue;             // only session docs named: bookkeeping, not work
    // blind: no cd or -C, and none of the staged paths is under the line's folder today. The commit was made, but where
    // is a guess (the shell stood somewhere else, or the files are gone since): it proves work, it does not pick a repo
    const blind = !gitC(m[1], null, m.index) && !lastCd(m.index) && !spec.length && !!staged.length && !!lineCwd && !staged.some(t => /[$*]/.test(t) || isAbsolute(t) || existsSync(join(lineCwd, t)));
    // named: the commit says which work files it took. last: nothing runs after it on that line, so the line's exit code is its own
    commits.push({ p: dir, named: paths.some(t => t !== '.' && !isDoc(t)), blind, last: !cmd.slice(msgEnd).trim() });
  }
  const keep = p => p && !/[\\/]\.aichats([\\/]|$)/.test(p);       // session-doc bookkeeping never votes
  return { cds: seen.map(d => d.p).filter(keep), commits: commits.filter(c => keep(c.p)), recs };
}

// ---------- tool calls that did nothing ----------
// The tool calls of one log whose result was an error or a denial, matched by tool_use_id. Such a call wrote nothing,
// so it gives no repo credit and makes no claim on a record. Value false = it never ran (refused, blocked by a hook, a
// file edit that failed): it counts for nothing. Value true = a shell command that did run and ended with an exit code
// ("Exit code 1"): the log does not say which part failed (most often the fetch or push after a commit that did go
// in), so it counts as before, except a commit that is the last command of the line: that one did not go in. Any other
// commit on such a line is marked shaky (see parseSession): it can place a new record, it can never move one.
function failedCalls(lines) {
  const bad = new Map();
  for (const line of lines) {
    if (!/"is_error":\s*true/.test(line)) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const c = o.message && o.message.content;
    if (Array.isArray(c)) for (const b of c) if (b && b.type === 'tool_result' && b.is_error && b.tool_use_id) {
      const t = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? (b.content.find(x => x && x.text) || {}).text || '' : '';
      bad.set(b.tool_use_id, /^\s*Exit code \d/.test(t));
    }
  }
  return bad;
}

// ---------- per-session parse (single pass) ----------
function parseSession(file) {
  let content; try { content = readFileSync(file, 'utf8'); } catch { return null; }
  const lines = content.split('\n');
  const cwds = new Set(), branches = new Set(), writePaths = new Set(), madePaths = new Set(), readPaths = new Set(), bashCds = new Set(), bashRecs = new Set();
  let model = null, firstTs = null, lastTs = null, turns = 0, isAutoSummary = false, title = null, customTitle = null;
  const userMsgs = [], asstTexts = [], commits = [];
  // a relative path (written or read) counts from the folder of its own log line, never from the folder the engine
  // runs in; with no folder on that line, or when the path is not text at all, it counts for nothing
  const abs = (fp, cwd) => typeof fp !== 'string' || !fp ? null : isAbsolute(fp) || isForeignPath(fp) ? fp : cwd && !isForeignPath(cwd) ? resolve(cwd, fp) : null;
  const noteWrite = (b, cwd) => {
    if (!['Edit', 'Write', 'NotebookEdit', 'MultiEdit'].includes(b.name)) return;
    const fp = abs(b.input.file_path || b.input.notebook_path, cwd);
    if (fp) writePaths.add(fp);
  };
  // a file the chat made new: the Write result says "create". An Edit, a Write over a file that was there ("update"),
  // or a call with no result in the log makes no such claim (see selfRecord)
  const noteMade = (o, cwd) => { const r = o.toolUseResult, fp = r && r.type === 'create' ? abs(r.filePath, cwd) : null; if (fp) madePaths.add(fp); };
  const failed = failedCalls(lines);
  for (const line of lines) {
    if (!line) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.timestamp) { if (!firstTs) firstTs = o.timestamp; lastTs = o.timestamp; }
    const cwd = typeof o.cwd === 'string' ? o.cwd : null;
    if (cwd) cwds.add(cwd);
    noteMade(o, cwd);
    if (o.gitBranch) branches.add(o.gitBranch);
    if (o.type === 'ai-title' && o.aiTitle) title = o.aiTitle;
    if (o.type === 'custom-title' && o.customTitle) customTitle = o.customTitle;
    if (o.type === 'user' && o.message) {
      const arr = o.message.content;
      const toolResultOnly = Array.isArray(arr) && arr.length > 0 && arr.every(b => b && b.type === 'tool_result');
      const first = typeof arr === 'string' ? arr : (Array.isArray(arr) ? ((arr.find(b => b && b.type === 'text' && b.text) || {}).text || '') : '');
      // not a human turn: skill bodies and hook text (isMeta), compaction summaries, local command echoes,
      // messages from another chat, finished background tasks, and the setup commands /model /effort /mcp /clear
      const machine = o.isMeta || o.isCompactSummary || /^\s*(<local-command-|Stop hook feedback|Another Claude session sent a message|<task-notification>|<command-name>\/(model|effort|mcp|clear)<)/.test(first);
      if (typeof arr === 'string') {
        // a real auto-summary log opens with this prompt and is short; a chat that only quotes it is not one
        if (turns === 0 && arr.length < 2000 && arr.includes('Please write a concise, factual summary')) isAutoSummary = true;
        if (!machine && arr.length > 5 && !arr.startsWith('[')) userMsgs.push(arr);
        if (!machine) turns++;
      } else if (Array.isArray(arr)) {
        if (!machine) for (const it of arr) if (it && it.type === 'text' && it.text) userMsgs.push(it.text);
        if (!toolResultOnly && !machine) turns++;   // count real human turns, not tool-result wrappers
      }
    }
    if (o.type === 'assistant' && o.message) {
      if (o.message.model && (!model || model === '<synthetic>')) model = o.message.model;   // a real model replaces a synthetic first line
      if (Array.isArray(o.message.content)) for (const b of o.message.content) {
        if (!b) continue;
        if (b.type === 'text' && typeof b.text === 'string' && b.text) asstTexts.push(b.text);
        if (b.type === 'tool_use' && b.input) {
          const bad = failed.get(b.id);   // undefined: the call went through; false: it never ran; true: it ran and ended in an error (see failedCalls)
          if (bad === false) continue;
          noteWrite(b, cwd);
          if (b.name === 'Read') { const fp = abs(b.input.file_path, cwd); if (fp) readPaths.add(fp); }
          if ((b.name === 'Bash' || b.name === 'bash') && typeof b.input.command === 'string') {
            const d = bashDirs(b.input.command, cwd);
            for (const p of d.cds) bashCds.add(p);
            for (const p of d.recs) bashRecs.add(p);
            // shaky: the line ended in an error, so whether this commit went in is a guess. Good enough to say where a new
            // record goes, never enough to move a record that is already filed (see solid in routeSession)
            commits.push(...(bad ? d.commits.filter(c => !c.last).map(c => ({ ...c, shaky: true })) : d.commits));
          }
        }
      }
    }
  }
  // subagent logs (<session>/subagents/**/agent-*.jsonl): only the files they wrote count,
  // not their turns, topics, model or working folders
  let lastActive = lastTs;
  const subWalk = (dir, depth) => {
    if (depth > 3) return;
    let ents; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.isDirectory()) { subWalk(join(dir, e.name), depth + 1); continue; }
      if (!/^agent-.*\.jsonl$/.test(e.name)) continue;
      let txt; try { txt = readFileSync(join(dir, e.name), 'utf8'); } catch { continue; }
      const ls = txt.split('\n'), bad = failedCalls(ls);
      for (const line of ls) {
        if (!line.includes('"tool_use"') && !line.includes('"type":"create"')) continue;
        let o; try { o = JSON.parse(line); } catch { continue; }
        noteMade(o, typeof o.cwd === 'string' ? o.cwd : null);
        if (o.timestamp && (!lastActive || o.timestamp > lastActive)) lastActive = o.timestamp;
        const c = o.message && o.message.content;
        if (Array.isArray(c)) for (const b of c) if (b && b.type === 'tool_use' && b.input && bad.get(b.id) !== false) noteWrite(b, typeof o.cwd === 'string' ? o.cwd : null);
      }
    }
  };
  subWalk(join(file.replace(/\.jsonl$/, ''), 'subagents'), 0);
  const meaningful = userMsgs.map(deCommand).filter(m => m.length > 15 && !isBoiler(m) && !m.startsWith('cd '));
  // not a chat: no real model at all, or a claude-mem observer run (working folder inside a .claude-mem folder;
  // a repo that only has claude-mem in its name is a real repo)
  const synthetic = !model || model === '<synthetic>' || [...cwds].some(c => /[\\/]\.claude-mem([\\/]|$)/.test(c));
  // summary seed: the last real reply (the result, not the opening plan), rule lines and flag rows stripped
  const tidy = t => t.replace(/\s+/g, ' ').replace(/[\u2500\u2501\u2550\u{1F3C1}]{3,}/gu, ' ').replace(/^[^\p{L}\p{N}`]+/u, '').trim();
  return {
    file, sessionId: basename(file, '.jsonl'),
    date: firstTs ? localDate(firstTs) : null, firstTs, lastTs, lastActive,
    model: normalizeModel(model), rawModel: model, turns, isAutoSummary, synthetic,
    title: scrub(title || customTitle || '').replace(/\s+/g, ' ').trim(),
    cwds: [...cwds], branches: [...branches],
    writePaths: [...writePaths], madePaths: [...madePaths], readPaths: [...readPaths], bashCds: [...bashCds], bashRecs: [...bashRecs], commits,
    topics: meaningful.slice(0, 5).map(m => scrub(m).replace(/\s+/g, ' ').trim().slice(0, 400)),
    asstSeed: tidy(scrub(asstTexts.findLast(t => tidy(t).length > 40) || '')).slice(0, 300),
  };
}

// ---------- local repo index (basename -> roots) for cross-machine rescue ----------
const LOCAL_REPO_INDEX = (() => {
  const idx = new Map();
  const add = root => { const b = baseOf(root); if (!idx.has(b)) idx.set(b, []); if (!idx.get(b).includes(root)) idx.get(b).push(root); };
  const scan = (dir, depth) => {
    if (depth > 4) return;
    let ents; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const root = ents.some(e => e.name === '.git') && resolveGitDir(dir);   // a linked worktree counts as its main repo
    if (root) add(root);
    // dot folders are skipped, except .worktrees: loop clones and task worktrees live there
    for (const e of ents) if (e.isDirectory() && e.name !== 'node_modules' && (!e.name.startsWith('.') || e.name === '.worktrees')) scan(join(dir, e.name), depth + 1);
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
// Rank: real work first, then everything else the chat did there, then the path (so a full tie has one answer).
// On a tie in real work a repo that sits inside the other one wins (~/src/foo over ~/src, ~/.claude/skills over
// ~/.claude: the outer commit is most often the wrap-up); routeSession takes the outer one out first.
const inside = (x, y) => (x.startsWith(y + sep) ? 1 : 0);
const RANK = (a, b) => (b.deliverable - a.deliverable) || (b.total - a.total) || (a.root < b.root ? -1 : 1);
// a folder repo like ~/src: it holds other repos and git-ignores them
const workspaceCache = new Map();
const isWorkspace = own => {
  if (!workspaceCache.has(own)) workspaceCache.set(own, [...LOCAL_REPO_INDEX.values()].flat().some(r => r.startsWith(own + sep) && gitIgnores(own, relative(own, r).split(sep)[0])));
  return workspaceCache.get(own);
};
const bareWorkspaceParent = p => p && !gitRootOf(p) && !p.startsWith(CLAUDE_DIR);
function routeSession(s) {
  const votes = new Map();              // routeKey -> {total, deliverable, files, solid, kind}
  // solid: real work that is certain (a file written, or a commit on a line that did not end in an error)
  const bump = (key, w, deliverable, kind, isFile, shaky) => {
    if (!votes.has(key)) votes.set(key, { total: 0, deliverable: 0, files: 0, solid: false, kind });
    const v = votes.get(key); v.total += w; if (deliverable) { v.deliverable += w; if (isFile) v.files += w; if (!shaky) v.solid = true; }
  };
  const add = (p, w, isWrite, isFile, shaky) => {
    const c = classifyPath(p); if (!c) return;
    const deliverable = isWrite && !isAmbientWrite(p);
    const key = c.root || `UNROUTED:${c.kind}`;
    bump(key, deliverable ? w : (isWrite ? 0.15 : w), deliverable, c.kind, isFile, shaky);
  };
  for (const p of s.writePaths) add(p, 3, true, true);
  // each git commit is deliverable work in that repo. Not counted: a commit that names no work file (git add -A,
  // commit -a) in a repo the chat wrote no file in, when the files went to a repo inside it (started in ~/src, files in
  // ~/src/foo, then "git add -A && git commit" in ~/src). A commit that names its work files always counts.
  const wrapUp = p => { const c = classifyPath(p), v = c && votes.get(c.root); return !!(c && c.root) && !(v && v.files) && [...votes].some(([k, x]) => x.files && inside(k, c.root)); };
  for (const c of s.commits) if (!c.blind && (c.named || !wrapUp(c.p))) add(c.p, 3, true, false, c.shaky);
  for (const p of s.bashCds) add(p, 2, false);
  for (const p of s.cwds) add(p, bareWorkspaceParent(p) ? 0.2 : 1.5, false);
  for (const p of s.readPaths) add(p, 0.3, false);

  const all = [...votes.entries()].filter(([k]) => !k.startsWith('UNROUTED')).map(([root, v]) => ({ root, ...v }));
  // a repo tied in real work with a repo inside it goes to the back before anything is sorted, so the order
  // the chat touched the repos in cannot change the answer (no real work anywhere is not a tie: activity decides)
  const outer = a => a.deliverable > 0 && all.some(b => b.deliverable === a.deliverable && inside(b.root, a.root));
  const routed = [...all.filter(a => !outer(a)).sort(RANK), ...all.filter(outer).sort(RANK)];

  let target, kind, reason, weight = 0, won = false, solid = false;
  const best = routed[0], second = routed[1];
  const thinTie = best && best.deliverable === 0 && second && (best.total - second.total) <= 1.0;
  if (best && !thinTie) {
    target = best.root; kind = best.kind; weight = best.total; won = best.deliverable > 0;
    // solid: certain work there, and the repo still wins when the shaky commits are left out
    solid = best.solid && (!s.commits.some(c => c.shaky) || routeSession({ ...s, commits: s.commits.filter(c => !c.shaky) }).target === target);
    reason = best.deliverable > 0
      ? `deliverable writes (w ${best.deliverable.toFixed(1)})`
      : `cwd/activity (w ${best.total.toFixed(1)}, no deliverable writes)`;
  } else {
    // no clear repo (thin tie or no vote): file it under the repo the chat was started in
    const start = s.cwds[0] && existsSync(s.cwds[0]) ? classifyPath(s.cwds[0]) : null;
    const rescue = start && start.root ? null : basenameRescue(s.cwds);
    if (start && start.root) { target = start.root; kind = start.kind; reason = 'no clear repo: filed under the start folder'; }
    else if (rescue) { target = rescue.root; kind = 'git'; reason = `cross-machine basename match (${rescue.bn})`; }
    else {
      const cwd = s.cwds[0] || 'unknown';
      // quarantine folder is named from the whole start path (/gone/a-b and /gone/a/b share one: each chat still gets its own dated folder there)
      target = join(UNROUTED_DIR, cwd.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'unknown');
      kind = 'unrouted';
      reason = thinTie ? `thin tie, no deliverable work (${best.root && baseOf(best.root)} vs ${second && baseOf(second.root)})` : `no routable repo (cwds: ${s.cwds.join(', ') || 'none'})`;
    }
  }
  const secondary = routed.filter(r => r.root !== target && (r.deliverable > 0 || r.total >= Math.max(2, weight * 0.34))).map(r => r.root).slice(0, 4);
  return { target, kind, reason, secondary, weight, won, solid };
}

// ---------- slug / topic ----------
const STOP = new Set(('the a an and or of to for in on with this that lets let me we i you it is are be do go just please can could would now then here there what how why our your my').split(' '));
function slug(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)
    .filter(w => w && !STOP.has(w)).slice(0, 3).join('-').slice(0, 40) || '';
}
function topicSlug(s) { for (const t of [s.title, ...s.topics, s.asstSeed.replace(/^\d{1,2}\W+/, '')]) { const sl = slug(t); if (sl && sl.length >= 4) return sl; } return 'session'; }

// ---------- UUID index (dedup safety net across all repos) ----------
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ID_LINE_RE = /session[ _-]?(id|uuid)|transcript|conversation log/i;
const DATED_RE = /^\d{4}-\d{2}-\d{2}/;
const GLOBAL_UUID = new Map();   // uuid -> [{ repo, folder }]
const RECORDS = [];              // every --00.md summary in a dated folder: { repo, folder, id, head }
// a metadata line: the label opens the line ("- **Session ID:** ...", "Transcript: ...", "| Session ID | ... |"),
// not a sentence that happens to hold the words, and not a quoted line
const META_ID_RE = /^\s*(?:[-*|]\s*)*(?:\*\*|__)?\s*(?:[A-Za-z]+\s+){0,2}(?:session[ _-]?(?:id|uuid)|transcript|conversation log)\s*(?:\*\*|__)?\s*[:|]/i;
const OPEN_ID_RE = /^\s*(?:[-*|]\s*)*(?:\*\*|__)?\s*(?:session[ _-]?(?:id|uuid)|transcript|conversation log)\b/i;
// The chat a record names: its "Session ID" line first, else its first "transcript" / "conversation log" line.
// A metadata line beats a mention in running text ("we fixed session ID ..."), and the metadata lines above the first
// "## " heading beat anything below it. Never the heading or the Topic line: those quote the chat's own words, which
// can name another chat's log.
// top = only those lines above the first heading, the one place that is sure enough to move a record on, and there only
// a label that opens the line (after list or bold marks). A line with words before the label ("Previous Session ID:",
// "We fixed session ID:") is weak: known, never enough to move. When the top lines name two chats (on two lines, or
// on one: "Session ID: A (forked from B.jsonl)"), whose record it is is a guess and the answer is null.
// The top of a record ends at the first heading after its "# " title, whatever its form ("## x", "### x", a line
// underlined with === or ---, a line that is only bold text), or at a code fence. One rule for the ID line and for the
// Project / Repo lines (see labelLines). -1: nothing ends it.
const HEAD_END_RE = /^#{1,6}\s|^\s*(```|~~~)|^\s*(={3,}|-{3,})\s*$|^\s*(\*\*|__)[^*_:]+(\*\*|__)\s*$/;
const topEnd = ls => { const t = ls.findIndex(l => l.trim() && !/^\s*<!--.*-->\s*$/.test(l)), title = t >= 0 && /^#\s/.test(ls[t]) ? t : -1; return ls.findIndex((l, i) => i > title && HEAD_END_RE.test(l)); };
function recordId(txt, top) {
  const all = txt.split('\n'), h = topEnd(all);
  const cand = ls => ls.filter(l => ID_LINE_RE.test(l) && l.match(UUID_RE) && !/^\s*#|\*\*Topic:\*\*/.test(l));
  const idOn = ln => { const ids = ln.match(UUID_RE); return (ids.find(u => ln.includes(u + '.jsonl')) || ids[0]).toLowerCase(); };
  // among metadata lines, one whose label opens the line ("Transcript: ...") beats one with words before it ("We fixed session ID: ...")
  const pick = c => { const meta = c.filter(l => META_ID_RE.test(l)), open = meta.filter(l => OPEN_ID_RE.test(l)), pool = open.length ? open : meta.length ? meta : c, ln = pool.find(l => /session[ _-]?(id|uuid)/i.test(l)) || pool[0]; return ln ? idOn(ln) : null; };
  const head = cand(all.slice(0, h < 0 ? 40 : Math.min(h, 40)).filter(l => META_ID_RE.test(l)));
  if (top) return new Set(head.flatMap(l => l.match(UUID_RE)).map(u => u.toLowerCase())).size > 1 ? null : pick(head.filter(l => OPEN_ID_RE.test(l)));
  return pick(head) || pick(cand(all));
}
const scannedRoots = new Set();
function indexRepoUuids(repoRoot) {
  if (scannedRoots.has(repoRoot)) return;
  scannedRoots.add(repoRoot);
  const aiDir = join(repoRoot, '.aichats');
  const walk = (d, depth) => {
    if (depth > 2) return;
    let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      // not records: the index backups in .archive, a nested repo's .git, and the index / readme files at the top
      // (and a .moving- folder: a move that was stopped half way, see --move-misfiled)
      if (e.isDirectory()) { if (!(depth === 0 && (e.name === '.archive' || e.name === '.git' || e.name.startsWith('.moving-')))) walk(join(d, e.name), depth + 1); }
      else if (e.name.endsWith('.md') && !(depth === 0 && /^(INDEX|README)\b/i.test(e.name))) {
        let sz = 0; try { sz = statSync(join(d, e.name)).size; } catch {}
        if (!e.name.includes('--00') && sz > 65536) continue;   // skip big verbatim exchange files
        let txt; try { txt = readFileSync(join(d, e.name), 'utf8'); } catch { continue; }
        // a record names its own chat on a "Session ID", "transcript" or "conversation log" line; a UUID anywhere else is only a mention
        const k = recordId(txt);
        // only a dated record folder can be moved; a loose file or a record under another folder is known but stays put
        const top = relative(aiDir, d).split(sep)[0], folder = DATED_RE.test(top) ? join(aiDir, top) : null;
        const zero = !!folder && d === folder && e.name.endsWith('--00.md');
        if (zero) RECORDS.push({ repo: repoRoot, folder, id: k, head: txt.slice(0, 3000) });
        if (!k) continue;
        if (!GLOBAL_UUID.has(k)) GLOBAL_UUID.set(k, []);
        // sure = named on a metadata line at the top of the record's summary; anything less is known but never moved
        const sure = zero && recordId(txt, true) === k, had = GLOBAL_UUID.get(k).find(x => x.repo === repoRoot);
        if (!had) GLOBAL_UUID.get(k).push({ repo: repoRoot, folder, sure });
        else if (sure && !had.sure) Object.assign(had, { folder, sure });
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

// the chat wrote its own record: <prefix>/.aichats/<dated folder>/<file>.md that still exists (last one written wins).
// A folder where any file names another chat on its ID line is that chat's record, which this one only edited:
// this chat is then not documented and gets a record of its own.
// weak = known, but never moved (the value is the reason): the record was made through the shell, or the chat edited a
// file in it without writing its --00.md summary (an old record with no Session ID that a later chat touched up).
// Either way the folder must be dated inside the chat's own days: a chat does not own a record from another day.
const names = f => { try { return recordId(readFileSync(f, 'utf8')); } catch { return null; } };
const mds = dir => { try { return readdirSync(dir).filter(f => f.endsWith('.md')).map(f => join(dir, f)); } catch { return []; } };
// a record folder that also names another chat is never moved on this chat's behalf (it would bounce between two repos)
const namesOther = (dir, id) => mds(dir).some(f => { const k = names(f); return k && k !== id; });
function selfRecord(s) {
  const id = s.sessionId.toLowerCase();
  const at = folder => {
    const prefix = dirname(dirname(folder)), root = gitRootOf(prefix);
    return { repo: root || prefix, folder, ...(root || prefix.startsWith(UNROUTED_DIR + sep) ? {} : { weak: 'it is in a folder that is no git repo, so it stays there' }) };
  };
  const inDays = folder => { const day = baseOf(folder).slice(0, 10); return day >= s.date && day <= localDate(s.lastTs); };
  for (const raw of [...s.writePaths].reverse()) {
    const p = isForeignPath(raw) ? raw : resolve(raw);   // one spelling per folder (a/./b is a/b), so two chats' claims on it meet
    if (!/[\\/]\.aichats[\\/]\d{4}-\d{2}-\d{2}[^\\/]*[\\/][^\\/]+\.md$/.test(p)) continue;
    let f = p;
    if (!existsSync(f)) {   // written in a task worktree that was merged and removed: the record is in the repo now
      const c = classifyPath(p); if (!c || !c.root) continue;
      f = join(c.root, '.aichats', baseOf(dirname(p)), baseOf(p)); if (!existsSync(f)) continue;
    }
    if (!inDays(dirname(f)) || namesOther(dirname(f), id)) continue;
    const zero = s.madePaths.some(w => /--00\.md$/.test(w) && dirname(isForeignPath(w) ? w : resolve(w)) === dirname(p));   // the same folder by its whole path, not by its name
    return { ...at(dirname(f)), ...(f !== p ? { weak: 'it was written in a work folder that is gone, so its owner is a guess' } : zero ? {} : { weak: 'the chat edited a file in it but did not make its summary, so its owner is a guess' }) };
  }
  // made with mkdir / cat > / Path() in a shell command: counts only when the folder is dated inside the chat's own
  // days and names no other chat (a repair chat makes such folders for other chats)
  for (const folder of [...s.bashRecs].reverse()) {
    if (!inDays(folder) || !mds(folder).length || namesOther(folder, id)) continue;
    return { ...at(folder), weak: 'it was made through the shell, so its owner is a guess' };
  }
  return null;
}

// A record whose chat log is gone cannot be routed by its work. What is left is the record's own "Project:" or
// "Repo:" line: when that names exactly one repo other than the one the record sits in, the record belongs there.
// Only for a record in a folder repo (see isWorkspace), which is where a chat started in that folder was filed.
// A path (~/src/foo, ~/.claude) counts as written; a bare name (foo) only for a repo inside that folder repo.
// Returns null (names no other repo), { to } (one repo, sure) or { why } (not sure: the record stays where it is).
const LABEL_RE = /^(\s*-?\s*(?:\*\*)?(Project|Repo|Repository):(?:\*\*)?)\s+(.*)$/i;
// the label lines the routing reads and the move rewrites, in the first 40 lines and up to a code fence (quoted text).
// An allow-list: the top of the record (see topEnd), the section "## Technical Details", where a record says which
// repo the work was in, and a section named only "## Repository", "## Repo" or "## Project". Every other section is skipped, whatever its name or depth ("## Summary",
// "## Next Steps", "### Repositories not touched"), and any heading ends "## Technical Details" too.
const labelLines = txt => {
  const ls = txt.split('\n').slice(0, 40), top = topEnd(ls), end = ls.findIndex(l => /^\s*(```|~~~)/.test(l)); let on = true;
  return (end < 0 ? ls : ls.slice(0, end)).map((l, i) => {
    if (top >= 0 && i >= top && HEAD_END_RE.test(l)) on = /^##\s+\W*(Technical Details|(Repo|Repository|Repositories|Project)\W*$)/i.test(l);
    return { i, m: on && l.replace(/\r$/, '').match(LABEL_RE) };
  }).filter(x => x.m);
};
const MANY = 'its Project and Repo lines name more than one repo';
function namedRepo(head, own) {
  const roots = new Set(), bare = new Set(); let unsure = false; const miss = [];
  for (const { m } of labelLines(head)) {
    if (/^[\s`'"*(]*(not|none|no|n\/a)\b/i.test(m[3])) continue;             // "Repo: not ~/src/foo", "Repo: none": names no repo
    if (/["'`]~?[\\/][^"'`]*\s[^"'`]*["'`]/.test(m[3])) unsure = true;      // a quoted path with a space in it
    for (const tok of m[3].split(/[\s`'"(),;]+/)) {
      const t = tok.replace(/[.:]+$/, ''); let r = null, near = [];
      if (/^(~[\\/]|[\\/])/.test(t) && !isForeignPath(t)) { const p = resolve(t.replace(/^~/, HOME)); r = existsSync(p) ? gitRootOf(p) : null; if (!r) miss.push(baseOf(p)); try { near = readdirSync(dirname(p)); } catch {} }
      else if (/^project$/i.test(m[2])) { const hit = LOCAL_REPO_INDEX.get(t); r = hit && hit.length === 1 && hit[0].startsWith(own + sep) ? hit[0] : null; near = [...LOCAL_REPO_INDEX.keys()]; }
      else { const hit = LOCAL_REPO_INDEX.get(t); if (hit && hit.length === 1 && hit[0] !== own) bare.add(hit[0]); }   // "Repo: bar": never the target, but a second repo all the same
      if (!r) continue;
      if (near.some(n => n.startsWith(baseOf(t) + ' ') && m[3].includes(n))) unsure = true;   // "foo api" sits next to "foo": which one is a guess
      if (r !== own) roots.add(r);
    }
  }
  if (unsure) return { why: 'the repo on its Project or Repo line has a space in its name, so which repo is a guess' };
  // "~/src/baz api" is not the repo "api". A path whose repo has since moved (same name, one such repo, the one named) is fine.
  const moved = n => { const hit = LOCAL_REPO_INDEX.get(n); return hit && hit.length === 1 && roots.size === 1 && roots.has(hit[0]); };
  if (roots.size && miss.some(n => !moved(n))) return { why: 'its Project or Repo line also names a path that is no repo, so which repo is a guess' };
  return roots.size > 1 || (roots.size && [...bare].some(b => !roots.has(b))) ? { why: MANY } : roots.size ? { to: [...roots][0] } : null;
}
// The one edit a move makes, on the same label lines: the Project line gets the new repo's name, and a Session ID
// line goes in under it when asked for (at the end of the file when the record has no Project line).
function reProject(txt, name, idLine) {
  const ls = txt.split('\n'), p = labelLines(txt).find(x => /^project$/i.test(x.m[2]));
  if (!p) return idLine ? txt.replace(/\s*$/, '') + `\n\n${idLine}\n` : txt;
  const eol = ls[p.i].endsWith('\r') ? '\r' : '';
  const bar = p.m[3].indexOf('|');   // "Project: src | Branch: x | Ticket: y": only the project changes, the other fields stay word for word
  ls[p.i] = `${p.m[1]} ${name}${bar < 0 ? '' : ' ' + p.m[3].slice(bar)}${eol}`;
  if (idLine) ls.splice(p.i + 1, 0, idLine + eol);
  return ls.join('\n');
}
// The one file a move may edit: the record's one --00.md summary, and only a regular file in a real folder (a write
// through a link would land outside the record). Two summaries can name two repos, so such a record is never moved.
function summaryOf(dir) {
  let fs = [];
  try { if (!lstatSync(dir).isDirectory()) return { why: 'the record folder is a link' }; fs = readdirSync(dir).filter(n => n.endsWith('--00.md')); } catch {}
  if (!fs.length) return { why: 'the record has no --00.md summary' };
  if (fs.length > 1) return { why: 'the record has more than one --00.md summary' };
  try { if (lstatSync(join(dir, fs[0])).isFile()) return { f: fs[0] }; } catch {}
  return { why: 'its summary is a link or not a regular file' };
}
const inoOf = d => { try { return lstatSync(d).ino; } catch { return null; } };
// A moved record must stay in version control. When the target repo git-ignores one of its files at the new path (the
// repo ignores *.png), git add there skips that file without a word while the old repo commits its removal. Git itself
// is asked (inside .aichats when that is its own repo). Returns the reason, or null.
function ignoredAt(src, dstRoot, name) {
  const ai = join(dstRoot, '.aichats'), nested = existsSync(join(ai, '.git'));
  const walk = (d, pre) => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? [join(pre, e.name), ...walk(join(d, e.name), join(pre, e.name))] : [join(pre, e.name)]));
  let rels = []; try { rels = walk(src, ''); } catch {}
  if (!rels.length) return null;
  try {
    const hits = execFileSync('git', ['-C', nested ? ai : dstRoot, 'check-ignore', '-z', '--stdin'], { input: rels.map(r => join(nested ? '' : '.aichats', name, r)).join('\0'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).split('\0').filter(Boolean);
    return hits.length ? `the target repo git-ignores ${hits.length} of its files (${hits[0]}), so a move would take them out of version control` : null;
  } catch (e) { return e.status === 1 ? null : 'git could not say whether the target repo ignores its files'; }   // exit 1: none is ignored
}

// ---------- containment: the one check before anything is written to, moved out of, or committed in a .aichats ----------
// holder = the folder the .aichats sits in (a repo root, or a quarantine folder). The .aichats and its .archive must be
// real folders and its INDEX.md a regular file: through a link, a write or a remove would land outside the repo.
// So must the quarantine folder and the folder above it. Returns the reason, or null when it is safe. A holder that fails
// is skipped whole and listed: no new record, no move in or out, no index rebuild, no commit. Every writer asks here: new record, move, index and its backup, commit, rehome.
// (A file with a second hard link needs no check: nothing is ever written in place, see viaTmp.)
function unsafe(holder) {
  const ai = join(holder, '.aichats'), st = p => { try { return lstatSync(p); } catch { return null; } };
  const a = st(ai), arch = st(join(ai, '.archive')), idx = st(join(ai, 'INDEX.md'));
  // a quarantine folder is made by the engine itself, so it and the folder above it must be real folders too
  if (holder.startsWith(UNROUTED_DIR + sep)) for (const d of [UNROUTED_DIR, holder]) { const s = st(d); if (s && !s.isDirectory()) return `${tilde(d)} is a link or not a real folder`; }
  if (a && !a.isDirectory()) return `${tilde(ai)} is a link or not a real folder`;
  if (arch && !arch.isDirectory()) return `${tilde(join(ai, '.archive'))} is a link or not a real folder`;
  if (idx && !idx.isFile()) return `${tilde(join(ai, 'INDEX.md'))} is a link or not a regular file`;
  return null;
}
// ---------- temp folders: whole or not at all ----------
// A new record, the copy of a moved one, and a new INDEX.md are built in a temp folder inside the .aichats they are for
// (mkdtemp: a name nothing else has) and renamed into place, so no half record is left and no file that is already
// there is ever written in place. Only the temp folders this run made are ever removed. Any other .moving- entry is
// left alone and listed, and --commit leaves every .moving- entry out (see the pathspec there).
const madeTmp = new Set();
function viaTmp(aiDir, name, build) {
  const t = mkdtempSync(join(aiDir, '.moving-')); madeTmp.add(t);
  try { build(join(t, name)); renameSync(join(t, name), join(aiDir, name)); }
  finally { for (const d of madeTmp) try { rmSync(d, { recursive: true, force: true }); madeTmp.delete(d); } catch {} }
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

// ---------- --repo: any path inside the repo, resolved to its root ----------
if (argv.includes('--repo')) {
  const abs = opt.repo && resolve(opt.repo);
  if (!abs || !existsSync(abs)) { console.error(`--repo: no such folder: ${abs || '(no path given)'}`); process.exit(1); }
  opt.repo = gitRootOf(abs);
  if (!opt.repo) { console.error(`--repo: not inside a git repo: ${abs}`); process.exit(1); }
}

// ---------- what the engine wrote and has not committed yet ----------
// --commit takes these paths only, so a person's own edits in .aichats stay out. Kept in a file, because a commit can
// fail (a merge in progress, a hook) or be left for a later run. paths: repo -> names inside its .aichats.
// moves: a record that left `from`; its removal is committed only when `to` holds the record in a commit.
const PENDING = join(CLAUDE_DIR, '.aichats-repair.pending.json');
let pending = { paths: {}, moves: [] };
const loadPending = () => {
  if (!existsSync(PENDING)) return;
  try { const p = JSON.parse(readFileSync(PENDING, 'utf8')); if (!p.paths || !Array.isArray(p.moves)) throw new Error('not in the expected form'); pending = p; }
  catch (e) { console.error(`${tilde(PENDING)} cannot be read: ${e.message}. Nothing was written. Move that file away and run again.`); process.exit(1); }
};
const savePending = () => { if (Object.keys(pending.paths).length || pending.moves.length) writeFileSync(PENDING, JSON.stringify(pending, null, 2)); else rmSync(PENDING, { force: true }); };
const wrote = (repo, name) => { const l = pending.paths[repo] ||= []; if (!l.includes(name)) l.push(name); };

// ---------- one writer at a time ----------
// Two --apply runs at once would each write a record for the same chat. The lock is taken before the plan is made (a
// plan made while another run writes is stale) and removed at exit. A lock whose run is gone (killed, reboot) is taken over.
// Known limit: two runs that start in the same instant on a stale lock can both take it over; use a lock folder if that ever shows
const LOCK = join(CLAUDE_DIR, '.aichats-repair.lock');
if (opt.apply) {
  const take = () => { mkdirSync(CLAUDE_DIR, { recursive: true }); writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); process.on('exit', () => { try { rmSync(LOCK); } catch {} }); };
  try { take(); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    let pid = NaN, alive = true; try { pid = Number(readFileSync(LOCK, 'utf8')); } catch {}
    try { process.kill(pid, 0); } catch (k) { alive = k.code !== 'ESRCH'; }
    if (alive) { console.error(`Another repair run is writing (pid ${pid}). Nothing was written. Run again when it is done. If no repair is running, remove ${tilde(LOCK)} first.`); process.exit(1); }
    rmSync(LOCK); take();
  }
  loadPending();
}

// ================= MAIN =================
const projectDirs = readdirSync(opt.projects, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => join(opt.projects, e.name));
let files = []; for (const pd of projectDirs) files.push(...findSessionFiles(pd));

const sessions = [], unplanned = []; let stillRunning = 0;
// did real work: a file written (not bookkeeping) or a git commit, inside a real repo
const didWork = s => s.commits.some(c => c.blind || (classifyPath(c.p) || {}).root) || s.writePaths.some(p => !isAmbientWrite(p) && (classifyPath(p) || {}).root);
for (const f of files) {
  // one log with a line the parser cannot take (a field of the wrong type) is listed and skipped; the run goes on
  let s = null; try { s = parseSession(f); } catch (e) { console.error(`chat log skipped, it could not be read: ${tilde(f)}: ${e.message}`); }
  if (!s || !s.date || s.isAutoSummary || s.synthetic) continue;
  s.live = Date.now() - Date.parse(s.lastActive) < LIVE_MS;                          // a chat this fresh may still be running
  if (s.turns < opt.minExch && !didWork(s)) { unplanned.push(s); continue; }           // a short chat counts only when it did work
  if (s.live) { stillRunning++; unplanned.push(s); continue; }   // still running: its repo can still change
  sessions.push(s);
}
sessions.sort((a, b) => (a.firstTs || '').localeCompare(b.firstTs || ''));

buildGlobalUuidIndex();

// route every chat first (dedup across repos needs each target's records read)
const routes = new Map();
for (const s of sessions) {
  const route = routeSession(s); routes.set(s, route);
  if (route.kind !== 'unrouted') indexRepoUuids(route.target);   // lazily dedup against the actual target
  for (const c of s.cwds) { const r = gitRootOf(c); if (r) indexRepoUuids(r); }   // and the repos the chat ran in, wherever they are
}
// Then who claims which record folder: its Session ID is on the record, or the chat wrote the record itself. Collected
// for every chat with a log before anything is decided or filtered (--repo, still running, too short to plan), so a
// record is never moved, or taken for a record with no log, on half the picture.
const claims = new Map();        // record folder -> ids of the chats that claim it
const copies = new Map();        // chat ID -> every log with that ID (the same log can sit under two project folders)
for (const s of [...sessions, ...unplanned]) {
  const id = s.sessionId.toLowerCase();
  copies.set(id, [...(copies.get(id) || []), s]);
  s.docs = [...(GLOBAL_UUID.get(id) || []), selfRecord(s)].filter(Boolean);
  for (const d of s.docs) if (d.folder) { if (!claims.has(d.folder)) claims.set(d.folder, new Set()); claims.get(d.folder).add(id); }
}
// A move is safe by refusal: when the owner or the record is not certain, the record stays and the reason is listed.
// One chat, one decision: when the copies of its log name two repos, or one copy is still running, nothing is moved for it.
const copyWhy = id => copies.get(id).some(s => s.live) ? 'a copy of its chat log is still running'
  : new Set(copies.get(id).filter(s => routes.has(s)).map(s => routes.get(s).target)).size > 1 ? 'two copies of its chat log name two repos' : null;
// a .git file left behind by a copy (a submodule whose parent is gone) looks like a repo to gitRootOf: ask git itself
const notRepo = r => { if (r.startsWith(UNROUTED_DIR + sep)) return null; try { if (realpathSync(git(r, 'rev-parse', '--show-toplevel').trim()) === realpathSync(r)) return null; } catch {} return `git does not know ${tilde(r)} as a repo`; };
const whyNot = (doc, id, to) => !doc.folder ? 'it is not in a dated record folder'
  : dirname(dirname(doc.folder)) !== doc.repo ? "it is not in the repo's own .aichats folder (a .aichats deeper in the repo, or in a worktree)"
  : doc.weak ? doc.weak
  : doc.sure === false ? 'its Session ID is not on a metadata line at the top of the summary'
  : claims.get(doc.folder).size > 1 ? 'two chats claim it'
  : namesOther(doc.folder, id) ? 'another file in it names a different chat'
  : copyWhy(id) || notRepo(doc.repo) || notRepo(to) || unsafe(dirname(dirname(doc.folder))) || unsafe(to) || summaryOf(doc.folder).why || ignoredAt(doc.folder, to, baseOf(doc.folder)) || (holdsSecret(doc.folder) ? HOLDS_SECRET : null);
// decide + dedup (across repos + in-run)
const plan = [], left = []; const plannedUuids = new Set();
for (const s of sessions) {
  const id = s.sessionId.toLowerCase(), route = routes.get(s);
  if (plannedUuids.has(id)) continue;           // in-run dedup
  // already documented: never write a second record
  const doc = s.docs.find(d => d.repo === route.target) || s.docs[0];
  let status = 'create', why = null;
  if (doc) {
    status = `skip (documented in ${baseOf(doc.repo)})`;
    // a move needs work in the target that is certain: a commit on a command line that ended in an error is not (see shaky)
    if (route.kind === 'git' && route.won && doc.repo !== route.target && !(why = route.solid ? whyNot(doc, id, route.target) : 'the other repo wins only by a commit on a command line that ended in an error')) status = `misfiled (in ${baseOf(doc.repo)}, belongs in ${baseOf(route.target)})`;
  }
  if (opt.repo && route.target !== opt.repo && !((why || status.startsWith('misfiled')) && doc.repo === opt.repo)) continue;
  if (status === 'create') plannedUuids.add(id);
  if (why) left.push({ id: s.sessionId, folder: doc.folder || doc.repo, from: doc.repo, to: route.target, reason: why });
  // filed right, and a second record of the same chat sits in another repo (a move that could not remove the old
  // folder leaves one): listed on every run until a person removes it
  // (not a loop clone or task worktree of that repo, .worktrees/<repo>-<task>: there it is the same committed record)
  const sameRepo = o => o.repo === doc.repo || (/[\\/]\.worktrees[\\/][^\\/]+$/.test(o.repo) && baseOf(o.repo).startsWith(baseOf(doc.repo) + '-'));
  if (doc && doc.repo === route.target) for (const [folder, from] of new Map(s.docs.filter(o => o.folder && !sameRepo(o)).map(o => [o.folder, o.repo])))
    left.push({ id: s.sessionId, folder, from, to: route.target, reason: `the chat also has a record in ${baseOf(doc.repo)}, where it belongs: this one may be a copy left by a move` });
  plan.push({ s, route, status, doc });
}
// records whose chat log is gone: misfiled when the record itself names one other repo (see namedRepo)
const hasLog = new Set(files.map(f => basename(f, '.jsonl').toLowerCase())), seenRec = new Set();
for (const r of RECORDS) {
  if ((r.id && hasLog.has(r.id)) || claims.has(r.folder) || seenRec.has(r.folder) || !isWorkspace(r.repo)) continue;
  const n = namedRepo(r.head, r.repo);
  if (!n || (opt.repo && n.to !== opt.repo && r.repo !== opt.repo)) continue;
  seenRec.add(r.folder);
  // never bounce: in its new repo, with the Project line rewritten, the record must not name yet another repo
  const why = n.why || (isWorkspace(n.to) && namedRepo(reProject(r.head, baseOf(n.to)), n.to) ? MANY : null) || notRepo(r.repo) || notRepo(n.to) || unsafe(r.repo) || unsafe(n.to) || summaryOf(r.folder).why || ignoredAt(r.folder, n.to, baseOf(r.folder)) || (holdsSecret(r.folder) ? HOLDS_SECRET : null);
  if (why) { left.push({ id: r.id, folder: r.folder, from: r.repo, to: n.to, reason: why }); continue; }
  plan.push({ s: { sessionId: r.id }, route: { target: n.to, kind: 'git', reason: "log gone, repo named on the record's Project or Repo line" },
    status: `misfiled (in ${baseOf(r.repo)}, belongs in ${baseOf(n.to)})`, doc: { repo: r.repo, folder: r.folder } });
}

// ---------- report ----------
const byRepo = new Map();
for (const p of plan) {
  if (!byRepo.has(p.route.target)) byRepo.set(p.route.target, { create: [], skip: [], misfiled: [], kind: p.route.kind });
  byRepo.get(p.route.target)[p.status === 'create' ? 'create' : p.status.startsWith('skip') ? 'skip' : 'misfiled'].push(p);
}
const orphans = detectOrphans();
const misfiled = plan.filter(p => p.status.startsWith('misfiled'));
// repos this plan would write to that fail the containment check (see unsafe): skipped whole on --apply, never committed
const blocked = [...new Set([...[...byRepo].filter(([, v]) => v.create.length).map(([root]) => root), ...(opt.repo ? [opt.repo] : [])])]
  .map(repo => ({ repo, reason: unsafe(repo) })).filter(b => b.reason);
const totals = {
  sessions: sessions.length, create: plan.filter(p => p.status === 'create').length, skip: plan.filter(p => p.status.startsWith('skip')).length,
  misfiled: misfiled.length, unrouted: plan.filter(p => p.status === 'create' && p.route.kind === 'unrouted').length, stillRunning, repos: byRepo.size,
};

if (opt.json) {
  console.log(JSON.stringify({
    totals,
    repos: [...byRepo.entries()].map(([root, v]) => ({ root, kind: v.kind, create: v.create.length, skip: v.skip.length, misfiled: v.misfiled.length,
      newSessions: v.create.map(p => ({ id: p.s.sessionId, date: p.s.date, model: p.s.model, turns: p.s.turns, topic: topicSlug(p.s), topics: p.s.topics, file: p.s.file, reason: p.route.reason, secondary: p.route.secondary })) })),
    skipped: plan.filter(p => p.status.startsWith('skip')).map(p => ({ id: p.s.sessionId, target: p.route.target, documentedIn: p.doc.repo })),
    misfiled: misfiled.map(p => ({ id: p.s.sessionId, from: p.doc.repo, to: p.route.target, folder: p.doc.folder, reason: p.route.reason })),
    left,
    blocked,
    orphans,
  }, null, 2));
} else {
  console.log(`\n=== .aichats repair ${opt.apply ? 'APPLY' : 'DRY RUN (plan only)'} ===`);
  console.log(`Sessions: ${totals.sessions}  |  repos targeted: ${totals.repos}  |  create: ${totals.create}  |  already documented: ${totals.skip}  |  misfiled: ${totals.misfiled}\n`);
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
  if (misfiled.length) {
    console.log(`\nMisfiled records (filed in one repo, the work was in another)${opt.repo ? '; a --repo run never moves them, run without --repo' : opt.apply && opt.move ? '' : '; --apply --move-misfiled moves them'}:`);
    for (const p of misfiled) console.log(`     - ${tilde(p.doc.folder || p.doc.repo)}  ->  ${tilde(join(p.route.target, '.aichats'))}  [${p.route.reason}]`);
  }
  if (left.length) {
    console.log(`\nRecords left in place (they may belong in another repo, but the owner or the target is not certain):`);
    for (const l of left) console.log(`     - ${tilde(l.folder)}  [${l.reason}]`);
  }
  if (blocked.length) {
    console.log(`\nRepos skipped whole (not safe to write: nothing is written, moved or committed there until a person fixes it):`);
    for (const b of blocked) console.log(`     - ${b.reason}`);
  }
  if (orphans.length) {
    console.log(`\nOrphaned .aichats dumps (in NON-git dirs, never committed/synced):`);
    for (const o of orphans) console.log(`     - ${tilde(o.dir)}  (${o.sessionFolders} folders)  ${opt.rehome ? '' : 'use --rehome-orphans'}`);
  }
  if (stillRunning) console.log(`\n${stillRunning} chat(s) skipped as still running (last message under 60 minutes old).`);
  if (totals.unrouted) console.log(`\n${totals.unrouted} session(s) had no routable repo; they land under ${tilde(UNROUTED_DIR)}/ if applied.`);
  if (!opt.apply) console.log(`\nReview the plan above, then re-run with --apply to write.`);
}

// ---------- summary rendering ----------
function renderSummary(s, route, repoRoot) {
  const inRepo = s.writePaths.filter(p => { const c = classifyPath(p); return c && c.root === repoRoot && !isAmbientWrite(p); });
  const rel = p => { try { const r = relative(repoRoot, p); return r.startsWith('..') ? tilde(p) : r; } catch { return tilde(p); } };
  const topics = s.topics.length ? s.topics.map(t => `- ${t}`).join('\n') : `- ${s.title || '(no plain-language messages captured)'}`;
  const files = inRepo.length ? inRepo.slice(0, 30).map(p => `- \`${rel(p)}\``).join('\n') : '- (no deliverable file writes recorded in this repo)';
  const sec = route.secondary.length ? `\n## Also Touched (other repos)\n${route.secondary.map(r => `- \`${tilde(r)}\``).join('\n')}\n` : '';
  return scrub(`# AI Chat Session: ${s.title || topicSlug(s).replace(/-/g, ' ')}
- **Date:** ${s.date}
- **Model:** ${s.model}
- **Tool:** Claude Code
- **Project:** ${baseOf(repoRoot)}
- **Topic:** ${s.title || (s.topics[0] || s.asstSeed || 'n/a').slice(0, 120)}
- **Session ID:** ${s.sessionId}
- **Exchanges:** ${s.turns}
- **Branch(es):** ${s.branches.join(', ') || 'n/a'}
- **Reconstructed:** Yes, created by /spl-aichats-repair from conversation logs (routed by files-touched)

## Summary
${s.asstSeed || 'Reconstructed from conversation log; see Key Topics below.'}

## Key Topics Discussed
${topics}

## Files Touched (this repo)
${files}
${sec}
## Status
Reconstructed from the conversation log. Not reviewed by a person.

## Source
- **Raw conversation log:** \`${tilde(s.file)}\`
- **Routing:** ${route.reason}
- **Reconstructed by:** /spl-aichats-repair on ${today()}
`);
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
        if (sm) { const ln = sm.split('\n').map(x => x.replace(/<!--.*?-->/g, '').trim()).find(Boolean); if (ln) summary = scrub(ln).slice(0, 160); }   // no HTML comment: it could be one of the two markers
      }
    } catch {}
    return `### ${f} ([${model}])\n- ${summary}\n- Status: ${reconstructed ? 'Reconstructed' : 'Complete'} | Files: ${count}`;
  });
  return `${AUTO_START}\n\n# AI-Chats Index\n\n**Last Updated:** ${today()}\n\n## Sessions\n\n${entries.join('\n\n')}\n\n${AUTO_END}`;
}
function mergeIndex(repoRoot) {
  const aiDir = join(repoRoot, '.aichats');
  const indexPath = join(aiDir, 'INDEX.md');
  const bad = unsafe(repoRoot);
  if (bad) { console.log(`  index left alone: ${bad}`); return; }   // a write would land outside .aichats
  const block = scrub(buildAutoBlock(aiDir));
  if (!existsSync(indexPath)) { viaTmp(aiDir, 'INDEX.md', f => writeFileSync(f, block + '\n')); wrote(repoRoot, 'INDEX.md'); return; }
  const prev = readFileSync(indexPath, 'utf8');
  if (prev.search(SECRET_RE) >= 0) { console.log(`  INDEX.md looks like it holds a secret, left alone: ${tilde(indexPath)}`); return; }   // its backup would be committed
  const hasStart = prev.includes(AUTO_START), hasEnd = prev.includes(AUTO_END);
  // one marker without its pair: appending would add a second full list, so leave the file for a person to fix
  if (hasStart !== hasEnd) { console.log(`  INDEX.md has one auto marker without its pair, left alone: ${tilde(indexPath)}`); return; }
  // function replacer: a "$" in a summary line must not act as a replace pattern
  const next = hasStart
    ? prev.replace(new RegExp(`${AUTO_START}[\\s\\S]*?${AUTO_END}`), () => block)
    : prev.replace(/\s*$/, '') + `\n\n---\n\n${block}\n`;   // legacy / hand-curated index: preserve it verbatim, append the auto block
  if (next === prev) return;
  // Back up before any change: always a new file ("wx": never over an older
  // backup, never through a link), and no backup means no change. Then the new index is published whole by a rename:
  // a full disk cannot leave half an index, and a second hard link of the old file (a snapshot) keeps the old text.
  // (The new file keeps the old one's mode; its owner is the user who runs the repair.)
  accessSync(indexPath, constants.W_OK);                         // a read-only index stays as it is
  const arch = join(aiDir, '.archive'); mkdirSync(arch, { recursive: true });
  for (let n = 0; ; n++) try { const b = `INDEX.${stamp()}${n ? `-${n}` : ''}.md`; writeFileSync(join(arch, b), prev, { flag: 'wx' }); wrote(repoRoot, `.archive/${b}`); break; } catch (e) { if (e.code !== 'EEXIST' || n > 20) throw e; }
  const mode = statSync(indexPath).mode & 0o7777;
  viaTmp(aiDir, 'INDEX.md', f => { writeFileSync(f, next); chmodSync(f, mode); });   // the new file keeps the mode of the old one
  wrote(repoRoot, 'INDEX.md');
}

// ---------- apply (main create; skipped in rehome-only mode) ----------
if (opt.apply && !opt.rehome) {
  let created = 0, moved = 0, notWritten = 0; const touched = new Set(), leftover = new Set(); const seqCache = new Map();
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
    if (unsafe(repoRoot)) { notWritten++; continue; }             // listed above, under "Repos skipped whole"
    // one chat that cannot be written is listed and the run goes on; its folder is built in a temp folder, so a
    // write that fails leaves no empty dated folder
    try {
      mkdirSync(aiDir, { recursive: true });
      // seed README.md for brand-new .aichats dirs (never over a file or a link that is there)
      const readmeDst = join(aiDir, 'README.md');
      if (!existsSync(readmeDst) && existsSync(README_SRC)) { try { copyFileSync(README_SRC, readmeDst, constants.COPYFILE_EXCL); wrote(repoRoot, 'README.md'); } catch {} }
      const name = namePart(`${p.s.date}-${pad2(seqFor(repoRoot, p.s.date))}-${topicSlug(p.s)}`);
      viaTmp(aiDir, name, d => { mkdirSync(d); writeFileSync(join(d, namePart(`${p.s.model}--00.md`)), renderSummary(p.s, p.route, repoRoot)); });
      created++; touched.add(repoRoot); wrote(repoRoot, name);
    } catch (e) { notWritten++; console.error(`  not written: chat ${p.s.sessionId} in ${tilde(aiDir)}: ${e.message}`); }
  }
  // misfiled records: move the folder into the repo the work was in (only with --move-misfiled)
  for (const p of misfiled) p.ino = inoOf(p.doc.folder);
  // never with --repo: a move always writes in two repos, and that run was given one
  if (opt.move && !opt.repo) for (const p of misfiled) {
    const src = p.doc.folder, from = dirname(dirname(src)), dstRoot = p.route.target, destAi = join(dstRoot, '.aichats'), id = p.s.sessionId, sum = summaryOf(src);
    // checked again right before the move: still the folder that was planned (an earlier move can put another one at that
    // path), it sits in the repo's own .aichats, and both ends still pass the containment check
    if (p.ino == null || inoOf(src) !== p.ino || from !== p.doc.repo || sum.why || unsafe(from) || unsafe(dstRoot) || (id && namesOther(src, id.toLowerCase()))) { console.error('move skipped, the record changed since the plan:', tilde(src)); continue; }
    let name = baseOf(src);
    if (existsSync(join(destAi, name))) {           // name taken there: next free sequence number for that day
      const m = name.match(/^(\d{4}-\d{2}-\d{2})-\d{2,}-(.*)$/);
      if (!m) { console.error('move skipped, name taken:', tilde(join(destAi, name))); continue; }
      do { name = `${m[1]}-${pad2(seqFor(dstRoot, m[1]))}-${m[2]}`; } while (existsSync(join(destAi, name)));
    }
    const ign = name === baseOf(src) ? null : ignoredAt(src, dstRoot, name);   // the plan asked for the old name only
    if (ign) { console.error(`move skipped: ${tilde(src)}: ${ign}`); continue; }
    // Two renames, each whole or not at all. First the old folder goes into a .moving- folder of its own in the same
    // .aichats (never read as a record, never committed), so a file saved at the old path from then on is not lost with
    // it. Then it is copied into a temp folder beside the target (works across devices too), edited there, and renamed
    // into place (see viaTmp). Only then is the old folder removed. When any step fails, the old folder is put back.
    const dest = join(destAi, name), old = baseOf(src); let hide = null;
    // checked first, so a move that cannot finish never starts: the old folder can be removed afterwards (else
    // the record would sit in both repos), and every folder in it can be read (cpSync ends the whole run on one that cannot)
    const canGo = d => { accessSync(d, constants.W_OK); for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) canGo(join(d, e.name)); };
    try {
      mkdirSync(destAi, { recursive: true });
      accessSync(dirname(src), constants.W_OK); canGo(src);
      hide = mkdtempSync(join(dirname(src), '.moving-')); renameSync(src, join(hide, old));
      viaTmp(destAi, name, tmp => {
        cpSync(join(hide, old), tmp, { recursive: true, verbatimSymlinks: true });   // a link inside the record is copied as it is written
        if (holdsSecret(tmp)) throw new Error(HOLDS_SECRET);
        // only the summary file changes (exchange files are word for word): its Project line, and a Session ID line
        // when the summary itself does not name the chat, so the next run still knows this record
        const txt = readFileSync(join(tmp, sum.f), 'utf8');
        const known = id && recordId(txt) === id.toLowerCase();
        const fixed = reProject(txt, baseOf(dstRoot), id && !known ? `- **Session ID:** ${id}` : null);
        if (fixed !== txt) writeFileSync(join(tmp, sum.f), fixed);
      });
    } catch (e) {
      // rmdir removes the .moving- folder only when it is empty
      if (hide) try { if (!existsSync(src)) renameSync(join(hide, old), src); } catch {}
      if (hide) try { rmdirSync(hide); } catch {}
      if (hide && existsSync(join(hide, old))) { leftover.add(hide); console.error(`  the record could not be put back: it is whole in ${tilde(join(hide, old))}`); }
      console.error('move fail', tilde(src), e.message); continue;
    }
    wrote(dstRoot, name); pending.moves.push({ from, old, to: dstRoot, name });
    moved++; touched.add(dstRoot); touched.add(from);             // both indexes need a rebuild
    console.log(`  moved: ${tilde(src)}  ->  ${tilde(dest)}`);
    // a locked or protected file in the old folder: what is left of it stays in its .moving- folder, out of the way
    try { rmSync(hide, { recursive: true }); } catch (e) { leftover.add(hide); console.error(`  moved, but the old folder could not be removed in full. What is left of it is in ${tilde(hide)} (not a record, never committed; remove it by hand): ${e.message}`); }
  }
  // --repo: rebuild that repo's index even when this run wrote nothing new there
  if (opt.repo && existsSync(join(opt.repo, '.aichats'))) touched.add(opt.repo);
  // a .moving- entry that is still here was not made by this run (its own are gone by now, or listed above): never a
  // record, never removed, never committed. It may be what a stopped run or a failed removal left, or a person's own
  // folder. Listed on every --apply run, in every repo that was read, until a person removes it.
  for (const repoRoot of new Set([...scannedRoots, ...touched])) try { for (const n of readdirSync(join(repoRoot, '.aichats'))) if (n.startsWith('.moving-') && !leftover.has(join(repoRoot, '.aichats', n))) console.log(`  left alone, not made by this run: ${tilde(join(repoRoot, '.aichats', n))}`); } catch {}
  for (const repoRoot of touched) try { mergeIndex(repoRoot); } catch (e) { console.error(`  index not rebuilt in ${tilde(repoRoot)}: ${e.message}`); }

  // optional local commit, by path: only what the engine wrote (see pending), nothing else that is staged or changed
  savePending();
  const committed = new Set();
  if (opt.commit) {
    const place = repo => { const ai = join(repo, '.aichats'), nested = existsSync(join(ai, '.git')); return { cwd: nested ? ai : repo, at: n => (nested ? n : `.aichats/${n}`), git: nested || !!gitRootOf(repo) }; };   // nested: .aichats is its own repo
    const inHead = (cwd, p) => { try { return !!git(cwd, 'ls-tree', '-r', 'HEAD', '--', p).trim(); } catch { return false; } };   // no commit yet: false
    // true: nothing of these names is left to commit
    const commitNames = (repo, names) => {
      if (!existsSync(repo)) return true;
      const { cwd, at, git: isGit } = place(repo), bad = unsafe(repo), lit = (...a) => git(cwd, '--literal-pathspecs', ...a);
      if (!isGit) return true;
      if (bad) { console.log(`  not committed: ${tilde(cwd)}: ${bad}`); return false; }
      try {
        const gitDir = git(cwd, 'rev-parse', '--absolute-git-dir').trim();
        if (['MERGE_HEAD', 'rebase-merge', 'rebase-apply'].some(f => existsSync(join(gitDir, f)))) { console.log(`  not committed, merge or rebase in progress: ${tilde(cwd)}`); return false; }
        const ignored = p => { try { git(cwd, 'check-ignore', '-q', '--', p); return true; } catch { return false; } };
        const paths = [...new Set(names.map(at))].filter(p => {
          if (lit('ls-files', '--', p).trim() || inHead(cwd, p)) return true;
          if (!existsSync(join(cwd, p))) return false;
          if (!ignored(p)) return true;
          console.log(`  not committed, git ignores it: ${tilde(join(cwd, p))}`); return false;
        });
        // staged before, or deleted: only a path that is on disk or in the index can be added again
        const add = paths.filter(p => existsSync(join(cwd, p)) || lit('ls-files', '--', p).trim());
        if (add.length) lit('add', '-A', '--', ...add);
        if (!paths.length || !lit('status', '--porcelain', '--', ...paths).trim()) return true;    // nothing new to commit
        lit('commit', '-q', '-m', 'docs(ai-chats): reconstruct session history via /spl-aichats-repair', '--', ...paths);
        const top = git(cwd, 'rev-parse', '--show-toplevel').replace(/\r?\n$/, '');
        if (!committed.has(top)) console.log(`committed: ${top}`);     // plain, one per repo: the push step reads these lines
        committed.add(top);
        return true;
      } catch (e) { console.error(`  commit failed in ${tilde(cwd)}: ${String(e.stderr || e.message).trim()}`); return false; }
    };
    const drop = (repo, names) => { const l = (pending.paths[repo] || []).filter(n => !names.includes(n)); if (l.length) pending.paths[repo] = l; else delete pending.paths[repo]; };
    const isIndex = n => n === 'INDEX.md' || n.startsWith('.archive/'), leaving = repo => pending.moves.filter(m => m.from === repo);
    const repos = [...new Set([...Object.keys(pending.paths), ...pending.moves.map(m => m.from)])].filter(r => !opt.repo || r === opt.repo), failed = new Set();
    // first what came in. A repo a record left waits with its index, so no commit there drops the record too early
    for (const r of repos) {
      const out = leaving(r), names = (pending.paths[r] || []).filter(n => !out.length || (!isIndex(n) && !out.some(m => m.old === n)));
      if (names.length) { if (commitNames(r, names)) drop(r, names); else failed.add(r); }
    }
    // then the repos a record left, each only when the record is in a commit of the repo it went to
    const arrived = m => { try { const { cwd, at } = place(m.to), p = at(m.name); return inHead(cwd, p) && !git(cwd, '--literal-pathspecs', 'status', '--porcelain', '--ignored', '--', p).trim(); } catch { return false; } };   // a file git ignores there is not in the commit
    for (let again = true; again;) {
      again = false;
      for (const r of repos) {
        const out = leaving(r); if (!out.length || failed.has(r)) continue;
        const ok = out.filter(arrived), names = [...ok.map(m => m.old), ...(ok.length === out.length ? (pending.paths[r] || []).filter(isIndex) : [])];
        if (!ok.length) continue;
        if (!commitNames(r, names)) { failed.add(r); continue; }
        pending.moves = pending.moves.filter(m => !ok.includes(m)); drop(r, names); again = true;
      }
    }
    for (const r of repos) for (const m of leaving(r)) if (!arrived(m)) console.log(`  not committed: ${tilde(join(r, '.aichats', m.old))} was moved out, and ${tilde(m.to)} has not committed it yet`);
    savePending();
  }
  console.log(`\nApplied: ${created} summaries written${moved ? `, ${moved} misfiled records moved` : ''} across ${touched.size} repos. Indexes merged (prior INDEX.md backed up to .aichats/.archive/).`);
  if (notWritten) console.log(`${notWritten} chat(s) not written (each one is listed above with the reason). The rest of the run went on.`);
  if (misfiled.length && opt.repo) console.log(`${misfiled.length} misfiled record(s) left in place: a move writes in two repos, so a --repo run only lists it.`);
  else if (misfiled.length && !opt.move) console.log(`${misfiled.length} misfiled record(s) left in place. Re-run with --apply --move-misfiled to move them.`);
  if (opt.commit) console.log(`Committed .aichats in ${committed.size} repos (local only; push when ready).`);
  else console.log(`Not committed. A later run with --commit takes what this one wrote. To commit one repo later: --apply --commit --repo <path>`);
}

// ---------- rehome orphans ----------
// every name, link target and file content under a folder, as one text to compare; throws on what it cannot read
const treeOf = d => readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).map(e => {
  const p = join(d, e.name);
  if (e.isDirectory()) return `${JSON.stringify(e.name)}/{${treeOf(p)}}`;
  if (e.isSymbolicLink()) return `${JSON.stringify(e.name)}->${JSON.stringify(readlinkSync(p))}`;
  if (!e.isFile()) throw new Error(`not a regular file: ${tilde(p)}`);
  return `${JSON.stringify(e.name)}:${createHash('sha256').update(readFileSync(p)).digest('hex')}`;
}).join('\n');
if (opt.rehome && orphans.length) {
  // map every parsed session UUID -> its route target
  const routeByUuid = new Map();
  for (const s of sessions) routeByUuid.set(s.sessionId.toLowerCase(), routeSession(s));
  const backupRoot = join(CLAUDE_DIR, '.ai-chats-orphan-backups', stamp());
  let moved = 0, left = 0;
  for (const o of orphans) {
    const bad = unsafe(o.base);
    if (bad) { console.log(`  rehome skipped: ${bad}`); continue; }
    let folders = []; try { folders = readdirSync(o.dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch {}
    for (const f of folders) {
      const src = join(o.dir, f);
      const stay = why => { console.log(`  rehome skipped: ${tilde(src)}: ${why}`); left++; };
      // whose record it is must be certain: a dated folder, one summary, one chat named at the top of it (as for a move)
      if (!DATED_RE.test(f)) { stay('not a dated record folder'); continue; }
      const sum = summaryOf(src); if (sum.why) { stay(sum.why); continue; }
      let uuid = null; try { uuid = recordId(readFileSync(join(src, sum.f), 'utf8'), true); } catch {}
      if (!uuid) { stay('its summary does not name one chat at the top'); continue; }
      if (namesOther(src, uuid)) { stay('another file in it names a different chat'); continue; }
      if (holdsSecret(src)) { stay(HOLDS_SECRET); continue; }
      if (GLOBAL_UUID.has(uuid)) { console.log(`  skip (already documented in ${baseOf(GLOBAL_UUID.get(uuid)[0].repo)}): ${f}`); left++; continue; }
      const route = routeByUuid.get(uuid);
      if (!route || route.kind === 'unrouted' || !gitRootOf(route.target) || (opt.repo && route.target !== opt.repo)) { left++; continue; }
      indexRepoUuids(route.target);
      const destAi = join(route.target, '.aichats');
      const dest = join(destAi, f);
      if (existsSync(dest)) { console.log(`  rehome skipped, name taken: ${tilde(dest)}`); left++; continue; }
      if (unsafe(route.target)) { console.log(`  rehome skipped: ${unsafe(route.target)}`); left++; continue; }
      if (opt.apply) {
        // no whole backup, no move
        try {
          const before = treeOf(src), copy = join(backupRoot, baseOf(o.base), f);
          cpSync(src, copy, { recursive: true, verbatimSymlinks: true });
          if (treeOf(copy) !== before) throw new Error('the backup does not match');
        } catch (e) { stay(`no good backup, so it was not moved: ${e.message}`); continue; }
        try { mkdirSync(destAi, { recursive: true }); renameSync(src, dest); } catch (e) { stay(e.message); continue; }
        wrote(route.target, f);
        try { mergeIndex(route.target); } catch (e) { console.error(`  index not rebuilt in ${tilde(route.target)}: ${e.message}`); }
      }
      console.log(`  rehome: ${tilde(src)}  ->  ${tilde(dest)}`); moved++;
    }
  }
  if (opt.apply) savePending();
  console.log(`\nRehome ${opt.apply ? 'done' : 'plan'}: ${moved} folders ${opt.apply ? 'moved' : 'to move'}, ${left} could not be matched to a repo (left in place).${opt.apply ? ` Backup: ${tilde(backupRoot)}` : ''}`);
}
if (opt.rehome && !orphans.length) (opt.json ? console.error : console.log)('No orphaned .aichats folders found. --rehome-orphans runs alone and writes no new records; re-run with --apply and without it to write the plan.');
