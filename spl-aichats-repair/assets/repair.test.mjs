#!/usr/bin/env node
// Tests for repair.mjs. Run: node --test assets/repair.test.mjs
// Every case builds a throwaway HOME with mkdtemp (git repos under <HOME>/src, fake chat logs
// under <HOME>/.claude/projects) and runs the engine as a child process with HOME set to it.
// Nothing here reads or writes the real home folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, realpathSync, rmSync, symlinkSync, readlinkSync, chmodSync, linkSync, renameSync, statSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import os from 'node:os';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ENGINE = join(dirname(fileURLToPath(import.meta.url)), 'repair.mjs');
const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_CONFIG_NOSYSTEM: '1' };

// ---------- fixture builder ----------
function mkHome(t) {
  const home = realpathSync(mkdtempSync(join(os.tmpdir(), 'aichats-repair-test-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, ...GIT_ENV };
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env, encoding: 'utf8' });
  const repo = (...parts) => {
    const dir = join(home, ...parts); mkdirSync(dir, { recursive: true });
    git(dir, 'init', '-q', '-b', 'main'); git(dir, 'commit', '-q', '--allow-empty', '-m', 'init');
    return dir;
  };
  const src = repo('src');                       // a folder repo: it holds other repos and ignores all but its session docs
  writeFileSync(join(src, '.gitignore'), '*\n!.gitignore\n!.aichats\n');
  const projects = join(home, '.claude', 'projects'); mkdirSync(projects, { recursive: true });
  let n = 0;
  // one fake chat log; steps are built with u / say / wr / rd / sh below
  const chat = (cwd, steps, { ageMin = 180, sub = [], model = 'claude-opus-4-5-20251101' } = {}) => {
    const id = '00000000-0000-4000-8000-' + String(++n).padStart(12, '0');
    let i = 0; const ts = () => new Date(Date.now() - ageMin * 60000 + (i++) * 1000).toISOString();
    const row = st => st.user != null
      ? { type: 'user', cwd, timestamp: ts(), message: { role: 'user', content: st.user } }
      : { type: 'assistant', cwd, timestamp: ts(), message: { role: 'assistant', model, content: [st] } };
    const dir = join(projects, cwd.replace(/[^A-Za-z0-9]/g, '-')); mkdirSync(join(dir, id, 'subagents'), { recursive: true });
    // a Write step gets the result line a real log has: "create" for a new file ("update" when the step says so)
    const made = st => ({ type: 'user', cwd, timestamp: ts(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'w', content: 'ok' }] }, toolUseResult: { type: st.update ? 'update' : 'create', filePath: st.input.file_path } });
    const rows = sts => sts.flatMap(st => st.name === 'Write' && !st.id ? [row(st), made(st)] : [row(st)]).map(r => JSON.stringify(r)).join('\n') + '\n';
    writeFileSync(join(dir, id + '.jsonl'), rows(steps));
    if (sub.length) writeFileSync(join(dir, id, 'subagents', 'agent-a1.jsonl'), rows(sub));
    return id;
  };
  const run = (...flags) => {
    const r = spawnSync(process.execPath, [ENGINE, '--projects', projects, ...flags], { env, cwd: home, encoding: 'utf8', timeout: 120000 });
    return { ...r, out: r.stdout + r.stderr };
  };
  const plan = (...flags) => { const r = run('--json', ...flags); assert.equal(r.status, 0, r.out); return JSON.parse(r.stdout); };
  return { home, src, repo, git, chat, run, plan, env, projects };
}
const u = text => ({ user: text });
const say = text => ({ type: 'text', text });
const wr = file_path => ({ type: 'tool_use', name: 'Write', input: { file_path, content: 'x' } });
const rd = file_path => ({ type: 'tool_use', name: 'Read', input: { file_path } });
const sh = command => ({ type: 'tool_use', name: 'Bash', input: { command } });
const talk = [u('please build the thing we talked about'), say('Working on the thing now, one moment while I look around.'), u('keep going with it'), u('looks good, thank you')];
const targetOf = (p, id) => (p.repos.find(r => r.newSessions.some(s => s.id === id)) || {}).root;
const records = repo => { try { return readdirSync(join(repo, '.aichats')).filter(f => /^\d{4}-\d{2}-\d{2}-/.test(f)); } catch { return []; } };
const put = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); return file; };
const day = () => { const d = new Date(Date.now() - 180 * 60000), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };   // the local date of a fake chat

// ---------- the routing rule ----------
test('1 chat started in ~/src that wrote files in repo foo is filed in foo', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  // one file in foo, then the usual wrap-up commit in ~/src, in each form chats use: that commit is bookkeeping, not work
  const ids = [
    'git add .aichats RESUME.md && git commit -m "session wrap-up"',
    `git -C ${h.src} add .aichats RESUME.md && git -C ${h.src} commit -m "session wrap-up"`,
    `cd ${h.src} && git add -A && git commit -m "docs: wrap up"`,
    'git commit -am "docs: one" && git commit -am "docs: two"',
  ].map(cmd => h.chat(h.src, [...talk, wr(join(foo, 'a.js')), sh(cmd)]));
  // no file written at all: two commits in foo that stage only session docs lose to one real commit in bar
  const bar = h.repo('src', 'bar'); put(join(foo, '.aichats', 'INDEX.md'), ''); put(join(foo, 'RESUME.md'), '');
  const docs = h.chat(foo, [...talk, sh('git add .aichats && git commit -m docs'), sh('git add .aichats RESUME.md && git commit -m "docs: wrap up"'), sh(`git -C ${bar} commit -am fix`)]);
  const p = h.plan();
  for (const id of ids) assert.equal(targetOf(p, id), foo);
  assert.equal(targetOf(p, docs), bar);
});

test('23 a commit counts for its own repo: a git add in another repo, or a commit that names only session docs, changes nothing', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  put(join(foo, 'lib', 'a.js'), '');
  const a = h.chat(foo, [...talk, sh(`git -C ${foo} add .aichats && git -C ${bar} commit -am fix`)]);            // foo's docs were staged, bar's work was committed
  const b = h.chat(foo, [...talk, sh(`git commit -am fix && git -C ${bar} commit -m docs -- .aichats`)]);          // the commit in bar names only session docs
  const c = h.chat(h.src, [...talk, sh(`cd ${foo} && git add lib/a.js && git add .aichats && git commit -m feat`)]);   // two adds, one of them work
  // a wrap-up commit in ~/src names no file and is dropped; a commit there that names its work files is real work
  const d = h.chat(h.src, [...talk, wr(join(foo, 'a.js')), sh('git commit -m one -- app/x.js'), sh('git commit -m two -- app/y.js')]);
  const p = h.plan(), why = id => p.repos.flatMap(r => r.newSessions).find(s => s.id === id).reason;
  assert.equal(targetOf(p, a), bar);
  assert.equal(targetOf(p, b), foo);
  assert.equal(targetOf(p, c), foo);
  assert.match(why(c), /^deliverable/);
  assert.equal(targetOf(p, d), h.src);
});

test('2 chat started in ~/src with no clear repo is filed in ~/src, not quarantine', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  const id = h.chat(h.src, [...talk, sh('cd ' + foo + ' && ls')]);   // one look into foo: a thin tie, no winner
  const p = h.plan();
  assert.equal(targetOf(p, id), h.src);
  assert.equal(p.totals.unrouted, 0);
  assert.match(p.repos[0].newSessions[0].reason, /start folder/);
});

test('3 removed worktrees under ~/src/.worktrees count for their repo, not ~/src', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), wt = join(h.src, '.worktrees');
  const a = h.chat(foo, [...talk, sh('cd ' + join(wt, 'foo-T1') + ' && npm test'), sh('cd ' + join(wt, 'foo-T2') + ' && npm test')]);
  const b = h.chat(h.src, [...talk, wr(join(wt, 'foo-T9', 'x.js'))]);
  // a record written in a task worktree that was merged and removed is found in the repo: no second record
  const c = h.chat(foo, [...talk, wr(join(foo, 'a.js')), wr(join(wt, 'foo-T3', '.aichats', day() + '-01-merged', 'Opus-4.5--00.md'))]);
  put(join(foo, '.aichats', day() + '-01-merged', 'Opus-4.5--00.md'), '# AI Chat Session: merged\n');
  const p = h.plan();
  assert.equal(targetOf(p, a), foo);
  assert.equal(targetOf(p, b), foo);
  assert.deepEqual(p.skipped.map(s => [s.id, s.documentedIn]), [[c, foo]]);
});

test('16 a worktree inside a repo that git-ignores its folder still counts for that repo', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), wt = join(foo, '.claude', 'worktrees', 't1');
  put(join(foo, '.gitignore'), '.claude/\n');
  h.git(foo, 'worktree', 'add', '-q', wt, '-b', 't1');
  const live = h.chat(h.src, [...talk, wr(join(wt, 'a.js'))]);
  const gone = h.chat(h.src, [...talk, wr(join(foo, '.claude', 'worktrees', 't0', 'a.js'))]);   // removed after merge
  const p = h.plan();
  assert.equal(targetOf(p, live), foo);
  assert.equal(targetOf(p, gone), foo);
});

test('15 commits: git -c ... -C <repo> counts for that repo, words in an echo do not, a tie goes to the inner repo', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), cfg = h.repo('.claude'), skills = h.repo('.claude', 'skills');
  const a = h.chat(h.src, [...talk, sh(`git -c user.name=abc -C ${foo} commit -am fix`)]);
  const b = h.chat(h.src, [...talk, sh('echo "try git commit later"')]);
  const c = h.chat(h.src, [...talk, sh(`cd ${skills} && git add -A && git commit -m "add skills"`), sh(`cd ${cfg} && git commit -am "bump skills"`), rd(join(cfg, 'settings.json'))]);
  // -C holds for one git call only, a quoted -c value is one word, and two -C chain
  const d = h.chat(h.src, [...talk, sh('git -C foo status && git commit -am fix')]);
  const e = h.chat(h.src, [...talk, sh('git -c "user.name=Jane Doe" -C foo commit -am fix')]);
  const f = h.chat(h.src, [...talk, sh(`git -C ${h.src} -C foo commit -am fix`)]);
  // a three-way tie in real work: the outer repo never wins, and the order of the writes does not matter
  const [g1, g2] = [[skills, foo], [foo, skills]].map(o => h.chat(h.src, [...talk, wr(join(h.src, '.gitignore')), wr(join(o[0], 'a.md')), wr(join(o[1], 'a.md'))]));
  const p = h.plan(), why = id => p.repos.flatMap(r => r.newSessions).find(s => s.id === id).reason;
  assert.equal(targetOf(p, a), foo);
  assert.equal(targetOf(p, b), h.src);
  assert.match(why(b), /^cwd/);   // no commit counted
  assert.equal(targetOf(p, c), skills);
  assert.equal(targetOf(p, d), h.src);
  assert.match(why(d), /^deliverable/);
  assert.equal(targetOf(p, e), foo);
  assert.equal(targetOf(p, f), foo);
  assert.equal(targetOf(p, g1), skills);
  assert.equal(targetOf(p, g2), skills);
});

test('7 files written by a subagent log route the chat', t => {
  const h = mkHome(t), bar = h.repo('src', 'bar');
  const id = h.chat(h.src, talk, { sub: [wr(join(bar, 'x.js')), wr(join(bar, 'y.js'))] });
  assert.equal(targetOf(h.plan(), id), bar);
});

test('8 ~/src/.aichats being its own git repo never yields a .aichats/.aichats target', t => {
  const h = mkHome(t), inner = h.repo('src', '.aichats');
  const id = h.chat(inner, [...talk, rd(join(inner, 'INDEX.md')), sh('cd ' + inner + ' && git add -A && git commit -m docs')]);
  const p = h.plan();
  assert.equal(targetOf(p, id), h.src);
  assert.ok(p.repos.every(r => !r.root.endsWith('.aichats')));
  assert.equal(h.run('--apply').status, 0);
  assert.ok(!existsSync(join(inner, '.aichats')));
  assert.equal(records(h.src).length, 1);
});

// ---------- already documented, misfiled ----------
test('4 chat that wrote its own record is skipped, no second record', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  const own = put(join(foo, '.aichats', day() + '-01-own-record', 'Opus-4.5--00.md'), '# AI Chat Session: own record\n- **Project:** foo\n');
  const id = h.chat(foo, [...talk, wr(join(foo, 'a.js')), wr(own)]);
  const p = h.plan();
  assert.equal(p.totals.create, 0);
  assert.deepEqual(p.skipped.map(s => [s.id, s.documentedIn]), [[id, foo]]);
  assert.equal(h.run('--apply').status, 0);
  assert.deepEqual(records(foo), [day() + '-01-own-record']);
});

test('5 record in ~/src for a chat that wrote in foo is misfiled; --apply --move-misfiled moves it', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  const id = h.chat(h.src, [...talk, wr(join(foo, 'a.js')), wr(join(foo, 'b.js'))]);
  put(join(h.src, '.aichats', '2026-01-02-01-old-thing', 'Opus-4.5--00.md'), '# AI Chat Session: old thing\n- **Project:** src\n- **Session ID:** ' + id + '\n');
  const p = h.plan();
  assert.equal(p.totals.create, 0);
  assert.deepEqual(p.misfiled.map(m => [m.id, m.from, m.to]), [[id, h.src, foo]]);
  assert.match(h.run().stdout, /old-thing/);                                   // the text report lists it too
  assert.equal(h.run('--apply').status, 0);                                    // no flag: nothing moves
  assert.deepEqual(records(h.src), ['2026-01-02-01-old-thing']);
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual(records(h.src), []);
  assert.deepEqual(records(foo), ['2026-01-02-01-old-thing']);
  assert.match(readFileSync(join(foo, '.aichats', '2026-01-02-01-old-thing', 'Opus-4.5--00.md'), 'utf8'), /\*\*Project:\*\* foo\n/);
  // the move is all this run wrote: it alone must rebuild the index of the repo the record left and of the one it went to
  assert.match(readFileSync(join(foo, '.aichats', 'INDEX.md'), 'utf8'), /old-thing/);
  assert.doesNotMatch(readFileSync(join(h.src, '.aichats', 'INDEX.md'), 'utf8'), /old-thing/);
  const again = h.plan();
  assert.deepEqual([again.totals.create, again.totals.misfiled, again.totals.skip], [0, 0, 1]);
});

test('17 a moved record keeps its link to the chat: Session ID added to the summary, exchange files untouched', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), dir = join(h.src, '.aichats', day() + '-01-own');
  const own = put(join(dir, 'Opus-4.5--00.md'), '# AI Chat Session: own\n- **Project:** src\n'), quoted = '# Exchange 1\n- **Project:** src\n';
  put(join(dir, 'Opus-4.5--01.md'), quoted);
  const id = h.chat(h.src, [...talk, wr(join(foo, 'a.js')), wr(join(foo, 'b.js')), wr(own)]);   // wrote its own record, no Session ID line
  assert.equal(h.plan().totals.misfiled, 1);
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  const moved = join(foo, '.aichats', day() + '-01-own');
  assert.match(readFileSync(join(moved, 'Opus-4.5--00.md'), 'utf8'), new RegExp('\\*\\*Project:\\*\\* foo\\n- \\*\\*Session ID:\\*\\* ' + id));
  assert.equal(readFileSync(join(moved, 'Opus-4.5--01.md'), 'utf8'), quoted);
  const again = h.plan();
  assert.deepEqual([again.totals.create, again.totals.misfiled, again.totals.skip], [0, 0, 1]);
});

test('18 only a chat\'s own record counts: not one it edited, an index file or a backup; a loose file counts but never moves', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), out = h.repo('work', 'out');
  const rec = (repo, name, id) => put(join(repo, '.aichats', name, 'Opus-4.5--00.md'), '# AI Chat Session\n- **Project:** x\n- **Session ID:** ' + id + '\n');
  const a = h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  const aRec = rec(foo, '2026-01-02-01-chat-a', a);
  const b = h.chat(h.src, [...talk, wr(join(bar, 'b.js')), wr(join(bar, 'c.js')), wr(aRec)]);   // edited chat a's record
  const b2 = h.chat(h.src, [...talk, wr(join(bar, 'e.js')), wr(put(join(dirname(aRec), 'Opus-4.5--01.md'), '# Exchange 1\n'))]);   // edited an exchange file of it, one with no ID line
  const c = h.chat(foo, [...talk, wr(join(foo, 'c.js'))]);                                       // only named in index files
  put(join(h.src, '.aichats', '.archive', 'INDEX.2026-01-01-00-00-00.md'), '- Transcript: ' + c + '.jsonl\n');
  put(join(foo, '.aichats', 'INDEX.md'), '- see transcript ' + c + ' for the parser work\n');
  const d = h.chat(h.src, [...talk, wr(join(bar, 'd.js'))]);                                     // its record is a loose file
  put(join(h.src, '.aichats', 'loose.md'), '- **Session ID:** ' + d + '\n');
  const e = h.chat(out, [...talk, wr(join(foo, 'e.js')), wr(join(foo, 'f.js'))]);               // its record is in a repo outside ~/src
  rec(out, '2026-01-02-01-chat-e', e);
  const p = h.plan();
  assert.equal(targetOf(p, b), bar);
  assert.equal(targetOf(p, b2), bar);
  assert.equal(targetOf(p, c), foo);
  assert.deepEqual(p.skipped.map(s => s.id).sort(), [a, d].sort());
  assert.deepEqual(p.misfiled.map(m => [m.id, m.from, m.to]), [[e, out, foo]]);
});

test('19 a record the chat made through the shell counts, so no second record', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), name = day() + '-01-shell-made';
  put(join(foo, '.aichats', name, 'Opus-4.5--00.md'), '# AI Chat Session: shell made\n');
  const id = h.chat(foo, [...talk, wr(join(foo, 'a.js')), sh(`mkdir -p .aichats/${name} && cat > .aichats/${name}/Opus-4.5--00.md <<'EOF'\n# AI Chat Session: shell made\nEOF`)]);
  const p = h.plan();
  assert.deepEqual([p.totals.create, p.skipped.map(s => [s.id, s.documentedIn])], [0, [[id, foo]]]);
});

test('20 a record whose chat log is gone moves to the one repo its Project line names; when that repo is not certain it stays', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  h.repo('src', 'foo api'); h.repo('src', 'foo', 'inner'); put(join(foo, '.gitignore'), 'inner/\n');   // foo holds a repo of its own, like ~/src does
  const rec = (name, lines) => put(join(h.src, '.aichats', name, 'Opus-4.5--00.md'), '# AI Chat Session\n' + lines + '\n- **Session ID:** 99999999-0000-4000-8000-00000000000' + name[12] + '\n');
  rec('2026-01-02-01-foo-work', 'Project: src (~/src workspace root); primary work in foo');
  rec('2026-01-02-02-general', '- **Project:** src (~/src workspace root)');
  rec('2026-01-02-03-two-repos', 'Project: ~/src/foo\nRepo: ~/src');          // would go to foo, and from there back to ~/src
  rec('2026-01-02-04-spaces', '- **Project:** "~/src/foo api"');               // foo, or foo api?
  const p = h.plan();
  assert.deepEqual(p.misfiled.map(m => [m.from, m.to, m.folder]), [[h.src, foo, join(h.src, '.aichats', '2026-01-02-01-foo-work')]]);
  assert.deepEqual(p.left.map(l => [basename(l.folder), l.reason.slice(0, 30)]), [['2026-01-02-03-two-repos', 'its Project and Repo lines nam'], ['2026-01-02-04-spaces', 'the repo on its Project or Rep']]);
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual([records(h.src), records(foo)], [['2026-01-02-02-general', '2026-01-02-03-two-repos', '2026-01-02-04-spaces'], ['2026-01-02-01-foo-work']]);
  assert.match(readFileSync(join(foo, '.aichats', '2026-01-02-01-foo-work', 'Opus-4.5--00.md'), 'utf8'), /\nProject: foo\n/);   // a plain label is rewritten too
  assert.equal(h.plan().totals.misfiled, 0);
});

test('21 --move-misfiled: a taken name gets the next free number', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), baz = h.repo('src', 'baz'), name = day() + '-02-topic';
  h.chat(foo, [...talk, wr(join(foo, 'new.js'))]);                                 // gets <day>-01 in foo
  for (const r of [bar, baz]) {
    const id = h.chat(r, [...talk, wr(join(foo, 'a.js')), wr(join(foo, 'b.js'))]);
    put(join(r, '.aichats', name, 'Opus-4.5--00.md'), '- **Project:** x\n- **Session ID:** ' + id + '\n');
  }
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual(records(foo).sort(), [day() + '-01-build-thing-talked', name, day() + '-03-topic']);
});

// ---------- a move is safe by refusal ----------
test('24 two chats that claim one record: it stays, with the reason', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  const own = put(join(h.src, '.aichats', day() + '-01-shared', 'Opus-4.5--00.md'), '# AI Chat Session: shared\n- **Project:** src\n');
  const a = h.chat(h.src, [...talk, wr(join(foo, 'a.js')), wr(join(foo, 'b.js')), wr(own)]);
  const c = h.chat(h.src, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js')), wr(own)]);
  const p = h.plan();
  assert.deepEqual([p.totals.create, p.totals.misfiled, p.totals.skip], [0, 0, 2]);
  assert.deepEqual(p.left.map(l => [l.id, l.reason]), [[a, 'two chats claim it'], [c, 'two chats claim it']]);
  assert.match(h.run().stdout, /left in place[^]*shared {2}\[two chats claim it\]/);   // the text report lists it too
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual(records(h.src), [day() + '-01-shared']);
});

test('25 --repo, or a chat still running, never turns a chat\'s own record into a record with no log', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  const own = name => put(join(h.src, '.aichats', name, 'Opus-4.5--00.md'), '# AI Chat Session: notes\n- **Project:** foo\n');   // no Session ID line
  h.chat(h.src, [...talk, wr(own(day() + '-01-notes'))]);                       // filed in ~/src, where it ran
  h.chat(h.src, [...talk, wr(own(day() + '-02-live'))], { ageMin: 5 });
  assert.deepEqual([h.plan().totals.skip, h.plan().misfiled, h.plan('--repo', foo).misfiled], [1, [], []]);
  assert.equal(h.run('--apply', '--move-misfiled', '--repo', foo).status, 0);
  assert.deepEqual([records(h.src), records(foo)], [[day() + '-01-notes', day() + '-02-live'], []]);
});

test('26 a Session ID in running text is a mention; one below the first heading is known but not sure enough to move on', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), A = '99999999-0000-4000-8000-000000000001';
  const b = h.chat(h.src, [...talk, wr(join(foo, 'a.js')), wr(join(foo, 'b.js'))]);
  const c = h.chat(h.src, [...talk, wr(join(foo, 'c.js')), wr(join(foo, 'd.js'))]);
  // chat A's record (its log is gone) only talks about chat b
  put(join(h.src, '.aichats', '2026-01-02-01-chat-a', 'Opus-4.5--00.md'), `# AI Chat Session\n- **Project:** src\n- **Transcript:** ~/.claude/projects/x/${A}.jsonl\n\n## Summary\nWe fixed session ID ${b} in the parser.\n`);
  put(join(h.src, '.aichats', '2026-01-02-02-chat-c', 'Opus-4.5--00.md'), `# AI Chat Session\n- **Project:** src\n\n## Source\n- **Session ID:** ${c}\n`);
  // one ID line that names two chats, and an ID line under a "### " heading: known, not sure enough to move on either
  const [d, e] = [0, 0].map(() => h.chat(h.src, [...talk, wr(join(foo, 'e.js')), wr(join(foo, 'f.js'))]));
  put(join(h.src, '.aichats', '2026-01-02-03-forked', 'Opus-4.5--00.md'), `# AI Chat Session\n- **Project:** src\n- **Session ID:** ${A} (forked from ${d}.jsonl)\n`);
  put(join(h.src, '.aichats', '2026-01-02-04-under', 'Opus-4.5--00.md'), `# AI Chat Session\n### Previous work\n- **Session ID:** ${e}\n\n## Summary\nx\n`);
  const p = h.plan();
  assert.equal(targetOf(p, b), foo);                                               // not documented: it gets its own record
  assert.deepEqual(p.misfiled, []);
  assert.deepEqual(p.left.map(l => [l.id, l.reason]).sort(), [c, d, e].map(id => [id, 'its Session ID is not on a metadata line at the top of the summary']));
});

test('27 a record with no --00.md summary, or whose summary is a link, stays and nothing outside it is written', { skip: process.platform === 'win32' }, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  const ex = put(join(h.src, '.aichats', day() + '-01-no-summary', 'Opus-4.5--01.md'), '# Exchange 1\n');
  const a = h.chat(h.src, [...talk, wr(join(foo, 'a.js')), wr(join(foo, 'b.js')), wr(ex), wr(join(dirname(ex), 'Opus-4.5--00.md'))]);   // it wrote the summary too, and that file is gone today
  const b = h.chat(h.src, [...talk, wr(join(foo, 'c.js')), wr(join(foo, 'd.js'))]);
  const text = '- **Project:** src\n- **Session ID:** ' + b + '\n', outside = put(join(h.home, 'notes.md'), text);
  mkdirSync(join(h.src, '.aichats', day() + '-02-linked')); symlinkSync(outside, join(h.src, '.aichats', day() + '-02-linked', 'Opus-4.5--00.md'));
  assert.deepEqual(h.plan().left.map(l => [l.id, l.reason]), [[a, 'the record has no --00.md summary'], [b, 'its summary is a link or not a regular file']]);
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual([records(h.src).length, records(foo), readFileSync(outside, 'utf8'), readFileSync(ex, 'utf8')], [2, [], text, '# Exchange 1\n']);
});

test('28 a move whose copy fails half way leaves the record where it was and no half copy behind', { skip: process.platform === 'win32' || process.getuid() === 0 }, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), dir = join(h.src, '.aichats', '2026-01-02-01-bad');
  const id = h.chat(h.src, [...talk, wr(join(foo, 'c.js')), wr(join(foo, 'd.js'))]);
  put(join(dir, 'Opus-4.5--00.md'), '- **Project:** src\n- **Session ID:** ' + id + '\n');
  chmodSync(put(join(dir, 'Opus-4.5--01.md'), 'exchange\n'), 0);                  // cannot be read: the copy stops there
  const r = h.run('--apply', '--move-misfiled');
  assert.match(r.out, /move fail/);
  assert.deepEqual([records(foo), readdirSync(join(foo, '.aichats')).filter(f => f.startsWith('.moving-')), readdirSync(dir).sort()], [[], [], ['Opus-4.5--00.md', 'Opus-4.5--01.md']]);
  assert.match(readFileSync(join(dir, 'Opus-4.5--00.md'), 'utf8'), /Project:\*\* src/);
  assert.equal(h.plan().totals.misfiled, 1);                                       // still planned: the next run tries again
});

// ---------- shell forms, record lines, moves that must refuse ----------
test('29 commit credit: paths with no "--", redirects, -a, --dry-run, ( cd ), words in a message, a variable set twice, a half-quoted path', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), baz = h.repo('src', 'baz');
  const from = (cwd, ...cmds) => h.chat(cwd, [...talk, ...cmds.map(c => typeof c === 'string' ? sh(c) : c)]);
  const want = [
    [baz, from(foo, `git -C ${bar} commit -m docs .aichats && git -C ${bar} commit .aichats -m docs2 && git -C ${baz} commit -am real`)],   // session docs named with no "--"
    [foo, from(foo, 'git commit -am fix && git -C ../bar commit -m docs .aichats')],
    [h.src, from(h.src, wr(join(foo, 'a.js')), 'git commit -m one app/x.js', 'git commit -m two app/y.js')],                         // work files named with no "--"
    [foo, from(h.src, wr(join(foo, 'a.js')), ...[1, 2].map(n => 'git commit -m "$(cat <<\'EOF\'\nFix "foo bar" handling ' + n + '\nEOF\n)"'))],   // a message is never read as paths
    [foo, from(h.src, wr(join(foo, 'a.js')), 'git commit -m one # wrap up', 'git commit -m two # wrap up')],                          // nor is a comment
    [foo, from(foo, 'git commit -am fix && git -C ../bar commit -m docs -- .aichats > /dev/null')],                                   // a redirect is not a path
    [foo, from(foo, 'git commit -am fix && git -C ../bar commit -q -m docs -- .aichats 2>&1 | tail -3')],
    [foo, from(foo, 'git commit -am fix && git -C ../bar add .aichats 2>&1 && git -C ../bar commit -m docs')],
    [bar, from(foo, 'git -C ../bar add .aichats && git -C ../bar commit -am fix')],                                                   // -a takes more than what was staged
    [bar, from(foo, 'git -C ../bar add .aichats && git -C ../bar commit -m docs && git -C ../bar commit -m real')],                   // an add counts up to the next commit only
    [foo, from(foo, 'git commit -am fix && git -C ../bar commit --dry-run')],
    [foo, from(foo, '(cd ../bar && git status) && git commit -am fix')],                                                              // the group closed: the shell is back in foo
    [foo, from(foo, 'git commit -m "see git -C ../bar commit -m hi"')],
    [foo, from(foo, `D=${foo}; git -C "$D" commit -am fix; D=${bar}`)],
    [bar, from(foo, 'git -C "$HOME"/src/bar commit -m fix')],
    [bar, from(h.src, 'git -C foo -C ../bar commit -am fix')],                                                                        // two -C chain
    [foo, from(foo, 'git' + ' --no-pager'.repeat(60) + ' log --oneline')],                                                            // a long row of options is read in one pass
  ];
  const p = h.plan();
  want.forEach(([repo, id], i) => assert.equal(targetOf(p, id), repo, 'case ' + i));
});

test('30 a commit of a file that is gone today still proves work; with no real work anywhere a clear lead in activity wins', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  const gone = h.chat(foo, [u('remove the old file'), sh('git add -u old.js && git commit -m remove'), say('Done. The old file is removed and the change is committed.')]);
  // start folder deleted since; one look at ~/src and at foo, then four reads in ~/src
  const lead = h.chat(join(h.home, 'gone', 'zz'), [...talk, sh(`git -C ${h.src} status`), sh(`git -C ${foo} status`), rd(join(h.src, '.gitignore')), ...['a', 'b', 'c'].map(n => rd(join(h.src, '.aichats', n + '.md')))]);
  const p = h.plan();
  assert.deepEqual([p.totals.sessions, p.totals.unrouted, targetOf(p, gone), targetOf(p, lead)], [2, 0, foo, h.src]);
});

test('31 which chat and which repo a record names: the top lines win, two chats at the top is a guess, quoted sections are not read', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  h.repo('src', 'foo api');
  const rec = (name, text) => put(join(h.src, '.aichats', '2026-01-02-0' + name, 'Opus-4.5--00.md'), '# AI Chat Session\n' + text + '\n');
  const work = r => [wr(join(r, 'a.js')), wr(join(r, 'b.js'))], a = h.chat(h.src, talk), [b, c] = [0, 0].map(() => h.chat(h.src, [...talk, ...work(foo)])), d = h.chat(h.src, [...talk, ...work(bar)]);
  rec('1-chat-a', `- **Project:** src\n- **Transcript:** ~/.claude/projects/x/${a}.jsonl\n\n## Key Topics Discussed\n- Session ID: ${b} is the chat that broke, find out why`);
  rec('2-chat-c', `- **Project:** src\nTranscript: ${c}.jsonl\nWe fixed session ID: ${d}`);                    // two chats at the top: chat c's (its label opens the line), but not sure enough to move
  rec('3-topics', '- **Project:** src\n\n## Key Topics Discussed\n- Repo: ~/src/foo has the bug but do not touch it');
  rec('4-summary', '- **Project:** src\n\n## Summary\nRepo: ~/src/foo was mentioned.');
  rec('5-fenced', '- **Project:** src\n\n```\nRepo: ~/src/foo\n```');
  rec('6-details', '- **Project:** src\n\n## Technical Details\n- Repo: ~/src/foo');                               // a section that is not the chat's own words
  rec('7-sibling', 'Project: ~/src/foo api');                                                                      // foo, or foo api?
  rec('8-quoted', '- **Project:** "~/src/bar extra"');                                                             // a quoted path with a space
  const p = h.plan(), space = 'the repo on its Project or Repo line has a space in its name, so which repo is a guess';
  assert.deepEqual([targetOf(p, b), targetOf(p, d)], [foo, bar]);                   // only mentioned in another chat's record: each gets its own
  assert.deepEqual(p.skipped.map(s => s.id).sort(), [a, c].sort());
  assert.deepEqual(p.misfiled.map(m => [basename(m.folder), m.to]), [['2026-01-02-06-details', foo]]);
  assert.deepEqual(p.left.map(l => [basename(l.folder), l.id, l.reason]), [['2026-01-02-02-chat-c', c, 'its Session ID is not on a metadata line at the top of the summary'], ['2026-01-02-07-sibling', null, space], ['2026-01-02-08-quoted', null, space]]);
});

test('32 a record stays when its folder is a link, it has two summaries, or two spellings of its path are claimed; a moved one keeps its ID and its links', { skip: process.platform === 'win32' }, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), ai = join(h.src, '.aichats'), work = r => [wr(join(r, 'a.js')), wr(join(r, 'b.js'))];
  const text = '- **Project:** src\n', outside = put(join(h.home, 'elsewhere', 'notes', 'Opus-4.5--00.md'), text);
  mkdirSync(ai, { recursive: true }); symlinkSync(dirname(outside), join(ai, day() + '-01-linkdir'));
  h.chat(h.src, [...talk, ...work(foo), wr(join(ai, day() + '-01-linkdir', 'Opus-4.5--00.md'))]);
  put(join(ai, day() + '-02-two', 'A--00.md'), 'Repo: ~/src/foo\n'); put(join(ai, day() + '-02-two', 'B--00.md'), 'Repo: ~/src\n');   // log gone: would go to foo, and could come back
  // the chat's ID is only in an exchange file too big for the index to read
  const big = join(ai, day() + '-03-big'), own = put(join(big, 'Opus-4.5--00.md'), '# AI Chat Session: big\n' + text);
  const c = h.chat(h.src, [...talk, ...work(foo), wr(own)]);
  put(join(big, 'Opus-4.5--01.md'), '- **Session ID:** ' + c + '\n' + 'x'.repeat(70 * 1024)); put(join(big, 'assets', 'pic.png'), ''); symlinkSync('assets/pic.png', join(big, 'attachment'));
  const shared = put(join(ai, day() + '-04-shared', 'Opus-4.5--00.md'), text);
  h.chat(h.src, [...talk, ...work(foo), wr(shared)]); h.chat(h.src, [...talk, ...work(bar), wr(shared.replace('/.aichats/', '/./.aichats/'))]);
  const p = h.plan(), two = 'two chats claim it';
  assert.deepEqual(p.misfiled.map(m => [m.id, basename(m.folder)]), [[c, day() + '-03-big']]);
  assert.deepEqual(p.left.map(l => [basename(l.folder), l.reason]).sort(), [[day() + '-01-linkdir', 'the record folder is a link'], [day() + '-02-two', 'the record has more than one --00.md summary'], [day() + '-04-shared', two], [day() + '-04-shared', two]]);
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  const moved = join(foo, '.aichats', day() + '-03-big');
  assert.deepEqual([records(h.src), records(foo), readFileSync(outside, 'utf8')], [[day() + '-01-linkdir', day() + '-02-two', day() + '-04-shared'], [day() + '-03-big'], text]);
  assert.match(readFileSync(join(moved, 'Opus-4.5--00.md'), 'utf8'), new RegExp('Project:\\*\\* foo\\n- \\*\\*Session ID:\\*\\* ' + c));
  assert.equal(readlinkSync(join(moved, 'attachment')), 'assets/pic.png');
  const again = h.plan();
  assert.deepEqual([again.totals.create, again.totals.misfiled], [0, 0]);
});

test('33 a move that cannot finish never starts; a stale half copy is no record and is left alone; a second copy is listed; one index that fails does not stop the run', { skip: process.platform === 'win32' || process.getuid() === 0 }, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), ai = join(h.src, '.aichats'), rec = (repo, name, id) => put(join(repo, '.aichats', name, 'Opus-4.5--00.md'), '- **Project:** x\n- **Session ID:** ' + id + '\n');
  const a = h.chat(h.src, [...talk, wr(join(foo, 'a.js')), wr(join(foo, 'b.js'))]), sub = join(ai, '2026-01-02-01-sub', 'assets');
  rec(h.src, '2026-01-02-01-sub', a); put(join(sub, 'pic.png'), '');
  const b = h.chat(foo, [...talk, wr(join(foo, 'x.js'))]), stale = join(foo, '.aichats', '.moving-2026-01-01-01-stale');
  put(join(stale, 'Opus-4.5--00.md'), '- **Session ID:** ' + b + '\n');           // a half copy is not a record: chat b still gets one
  const c = h.chat(foo, [...talk, wr(join(foo, 'c.js'))]);
  rec(foo, '2026-01-02-02-here', c); rec(h.src, '2026-01-02-02-here', c);          // the same chat filed twice
  rec(h.repo('src', '.worktrees', 'foo-loop'), '2026-01-02-02-here', c);           // a loop clone of foo holds the same record: not a second copy
  h.chat(bar, [...talk, wr(join(bar, 'd.js'))]); const index = put(join(bar, '.aichats', 'INDEX.md'), '# my index\n');
  try {
    const p = h.plan();
    assert.deepEqual([p.totals.create, p.totals.skip, p.misfiled.map(m => m.id), targetOf(p, b)], [2, 1, [a], foo]);
    assert.deepEqual(p.left.map(l => [l.id, l.folder, l.reason.slice(0, 30)]), [[c, join(ai, '2026-01-02-02-here'), 'the chat also has a record in ']]);
    chmodSync(sub, 0); chmodSync(index, 0o444);                                    // a folder that cannot be read, an index that cannot be written
    let r = h.run('--apply', '--move-misfiled');
    assert.equal(r.status, 0, r.out);
    for (const re of [/move fail/, /index not rebuilt in [^\n]*bar/, /Applied: 2 summaries/]) assert.match(r.out, re);
    assert.deepEqual([existsSync(stale), records(foo).includes('2026-01-02-01-sub'), records(h.src)], [true, false, ['2026-01-02-01-sub', '2026-01-02-02-here']]);
    chmodSync(sub, 0o755); chmodSync(ai, 0o555);                                   // now the old folder could not be removed after the copy
    r = h.run('--apply', '--move-misfiled');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /move fail/);
    assert.deepEqual([records(foo).includes('2026-01-02-01-sub'), readdirSync(join(foo, '.aichats')).filter(f => f.startsWith('.moving-'))], [false, [basename(stale)]]);
    chmodSync(ai, 0o755);
    assert.equal(h.run('--apply', '--move-misfiled').status, 0);
    assert.deepEqual([records(foo).includes('2026-01-02-01-sub'), records(h.src)], [true, ['2026-01-02-02-here']]);
  } finally { for (const f of [sub, ai, index]) try { chmodSync(f, 0o755); } catch {} }
});

test('34 a repo whose INDEX.md is a link is skipped whole; a marker in a summary line does not double the index', { skip: process.platform === 'win32' }, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  const notes = put(join(foo, 'notes.md'), 'my notes\n'); mkdirSync(join(foo, '.aichats')); symlinkSync(notes, join(foo, '.aichats', 'INDEX.md'));
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  put(join(bar, '.aichats', '2026-01-01-01-x', 'Opus-4.5--00.md'), '# x\n\n## Summary\n<!-- ai-chats:auto:end -->\nthe real line\n');
  const r = h.run('--apply');
  assert.match(r.out, /Repos skipped whole[^]*foo\/\.aichats\/INDEX\.md is a link/);
  assert.deepEqual([records(foo).length, readFileSync(notes, 'utf8')], [0, 'my notes\n']);
  for (let i = 0; i < 3; i++) assert.equal(h.run('--apply', '--repo', bar).status, 0);
  const idx = readFileSync(join(bar, '.aichats', 'INDEX.md'), 'utf8');
  assert.deepEqual([idx.match(/^### /gm).length, idx.match(/Status:/g).length, /\n- the real line\n/.test(idx)], [1, 1, true]);
});

// ---------- one guard per class ----------
const posix = { skip: process.platform === 'win32' || process.getuid() === 0 };
const log = (h, repo) => h.git(repo, 'log', '--format=%s').trim().split('\n').length;   // 1 = only the first commit: the run committed nothing

test('35 containment: a repo whose .aichats or .archive is a link is skipped whole, listed, and never committed; INDEX.md is never written in place', posix, t => {
  const h = mkHome(t), [foo, bar, baz, qux] = ['foo', 'bar', 'baz', 'qux'].map(n => h.repo('src', n));
  // foo/.aichats is a link to a shared folder; the record in it belongs to a chat that did its work in bar
  const shared = join(h.home, 'shared', 'history'), a = h.chat(foo, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))]);
  put(join(shared, '2026-01-02-01-old', 'Opus-4.5--00.md'), '- **Project:** foo\n- **Session ID:** ' + a + '\n'); symlinkSync(shared, join(foo, '.aichats'));
  h.chat(foo, [...talk, wr(join(foo, 'c.js'))]);                                   // wants a new record in foo
  // baz/.aichats/.archive is a link to a backup folder, and its index is about to change
  const backup = join(h.home, 'backup'); mkdirSync(backup); put(join(baz, '.aichats', 'INDEX.md'), '# mine\n'); symlinkSync(backup, join(baz, '.aichats', '.archive'));
  h.chat(baz, [...talk, wr(join(baz, 'd.js'))]);
  // qux/.aichats/INDEX.md has a second hard link (a snapshot): safe, because the index is never written in place
  const snap = join(h.home, 'snap.md'); linkSync(put(join(qux, '.aichats', 'INDEX.md'), '# mine\n'), snap);
  h.chat(qux, [...talk, wr(join(qux, 'e.js'))]);
  // the quarantine folder is a link to an outside folder: a chat with no repo is not written through it
  const out = join(h.home, 'outside'); mkdirSync(out); symlinkSync(out, join(h.home, '.claude', '.ai-chats-unrouted'));
  h.chat('/gone/place', talk);
  const p = h.plan();
  let r = h.run('--apply', '--move-misfiled', '--commit');
  assert.equal(r.status, 0, r.out);
  r = h.run('--apply', '--commit', '--repo', foo);                                // --repo rebuilds the index and commits: not here
  assert.equal(r.status, 0, r.out);
  assert.deepEqual([readdirSync(shared), readdirSync(backup), records(baz), records(bar), readFileSync(snap, 'utf8')], [['2026-01-02-01-old'], [], [], [], '# mine\n']);
  assert.deepEqual([log(h, foo), log(h, baz), log(h, qux)], [1, 1, 2]);
  assert.match(readFileSync(join(qux, '.aichats', 'INDEX.md'), 'utf8'), new RegExp('# mine\\n[^]*' + records(qux)[0]));
  assert.deepEqual(readdirSync(join(qux, '.aichats')).filter(n => n.startsWith('.moving-')), []);
  assert.deepEqual([p.misfiled, p.left.map(l => [l.id, /foo\/\.aichats is a link/.test(l.reason)]), p.blocked.map(b => basename(b.repo)).sort(), readdirSync(out)], [[], [[a, true]], ['baz', 'foo', 'gone-place'], []]);
});

test('36 an old folder that cannot be removed in full after a move is left in a .moving- folder: git sees one whole delete, and no later run copies it or commits it', posix, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), ai = join(foo, '.aichats'), name = '2026-01-03-01-locked', old = join(ai, name);
  const id = h.chat(foo, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))]);
  put(join(old, 'Opus-4.5--00.md'), '- **Project:** foo\n- **Session ID:** ' + id + '\n'); put(join(old, 'pic.png'), '');
  h.git(foo, 'add', '.aichats'); h.git(foo, 'commit', '-q', '-m', 'records');
  // stands in for a locked or immutable file: the removal of the old folder deletes the summary, then fails on the picture
  h.env.NODE_OPTIONS = '--require ' + put(join(h.home, 'lock.cjs'), "const fs = require('fs'), path = require('path'), rm = fs.rmSync; fs.rmSync = (p, o) => { const d = path.join(String(p), '" + name + "'); if (!path.basename(String(p)).startsWith('.moving-') || !fs.existsSync(path.join(d, 'pic.png'))) return rm(p, o); fs.unlinkSync(path.join(d, 'Opus-4.5--00.md')); throw new Error('EPERM: pic.png is locked'); }; require('module').syncBuiltinESMExports();");
  let r = h.run('--apply', '--move-misfiled', '--commit');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /could not be removed in full[^\n]*\.moving-/);
  const rest = readdirSync(ai).filter(n => n.startsWith('.moving-'));
  assert.deepEqual([existsSync(old), rest.length, readdirSync(join(ai, rest[0], name)), records(bar), log(h, foo), log(h, bar)], [false, 1, ['pic.png'], [name], 3, 2]);
  // the old repo's commit takes the whole record out, and nothing of the .moving- folder goes in
  const gone = h.git(foo, 'show', '--no-renames', '--name-status', '--format=', 'HEAD').trim().split('\n').filter(l => /locked|moving/.test(l)).sort();
  assert.deepEqual(gone, ['D\t.aichats/' + name + '/Opus-4.5--00.md', 'D\t.aichats/' + name + '/pic.png']);
  h.chat(foo, [...talk, wr(join(foo, 'new.js'))]);                                 // a later run that writes to foo and commits there
  r = h.run('--apply', '--move-misfiled', '--commit');
  assert.match(r.out, /left alone, not made by this run[^\n]*\.moving-/);
  assert.deepEqual([records(bar), records(foo).length, /moving/.test(h.git(foo, 'show', '--name-only', '--format=', 'HEAD')), h.plan().totals.misfiled], [[name], 1, false, 0]);
});

test('37 a .moving- entry this run did not make is never removed and never committed', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), ai = join(foo, '.aichats'), keep = put(join(ai, '.moving-backup', 'notes.txt'), 'mine\n');
  put(join(ai, '.moving-file'), 'mine too\n');
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  const r = h.run('--apply', '--commit');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /left alone, not made by this run[^\n]*\.moving-backup/);
  const committed = h.git(foo, 'show', '--name-only', '--format=', 'HEAD');
  assert.deepEqual([readFileSync(keep, 'utf8'), readdirSync(ai).filter(n => n.startsWith('.moving-')).sort(), /INDEX\.md/.test(committed), /\.moving-/.test(committed)], ['mine\n', ['.moving-backup', '.moving-file'], true, false]);
  assert.match(h.git(foo, 'status', '--porcelain', '-uall'), /^\?\? \.aichats\/\.moving-backup\/notes\.txt$/m);            // not staged
});

test('38 a model name with a slash becomes one safe file name; a chat that cannot be written is listed and the run goes on', posix, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  h.chat(bar, [...talk, wr(join(bar, 'b.js'))], { model: 'anthropic/claude-sonnet-4.5' });
  mkdirSync(join(foo, '.aichats')); chmodSync(join(foo, '.aichats'), 0o555);       // foo cannot take a record
  try {
    const r = h.run('--apply');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /not written[^\n]*foo/);
    assert.match(r.out, /Applied: 1 summaries/);
    assert.deepEqual([readdirSync(join(foo, '.aichats')), records(bar).map(f => readdirSync(join(bar, '.aichats', f)))], [[], [['anthropic-claude-sonnet-4.5--00.md']]]);   // no empty dated folder
  } finally { chmodSync(join(foo, '.aichats'), 0o755); }
});

test('39 one chat, one decision: when two copies of its log name two repos, or one copy is still running, its record is not moved and is listed', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), work = r => [...talk, wr(join(r, 'a.js')), wr(join(r, 'b.js'))];
  // a second log with the same chat ID, under another project folder
  const copy = (id, cwd, steps, o) => { const dir = join(h.projects, cwd.replace(/[^A-Za-z0-9]/g, '-')); renameSync(join(dir, h.chat(cwd, steps, o) + '.jsonl'), join(dir, id + '.jsonl')); };
  const a = h.chat(foo, work(foo)); copy(a, bar, work(bar));                       // one copy says foo, the other says bar
  const b = h.chat(foo, work(bar)); copy(b, bar, work(bar), { ageMin: 5 });        // both say bar, and one is still running
  for (const [n, id] of [['1-a', a], ['2-b', b]]) put(join(foo, '.aichats', '2026-01-02-0' + n, 'Opus-4.5--00.md'), '- **Project:** foo\n- **Session ID:** ' + id + '\n');
  for (let i = 0; i < 2; i++) assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual([records(foo), records(bar)], [['2026-01-02-01-a', '2026-01-02-02-b'], []]);
  const p = h.plan();
  assert.deepEqual([p.misfiled, p.left.map(l => [l.id, l.reason])], [[], [[a, 'two copies of its chat log name two repos'], [b, 'a copy of its chat log is still running']]]);
});

test('40 ownership: a relative write path counts from the folder of its own log line; a label with words before it ("Previous Session ID") is never enough to move', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), rel = join('.aichats', '2026-01-01-01-session', 'Opus--00.md');
  put(join(h.home, rel), '# AI Chat Session: not yours\n');                        // the engine runs in <home>: an unrelated record at the same relative path
  const a = h.chat(bar, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js')), wr(rel)]);
  const b = h.chat(h.src, [...talk, wr(join(foo, 'a.js')), wr(join(foo, 'b.js'))]);
  put(join(h.src, '.aichats', '2026-01-02-01-other', 'Opus-4.5--00.md'), '# AI Chat Session\n- **Project:** src\n- **Previous Session ID:** ' + b + '\n');
  // a relative Read path counts the same way: from the chat's own folder (no repo there), not from <home>/foo
  h.repo('foo'); const e = h.chat(join(h.home, 'gone'), [...talk, rd(join('foo', 'README.md'))]);
  const p = h.plan();
  assert.ok(targetOf(p, e).startsWith(join(h.home, '.claude', '.ai-chats-unrouted')), targetOf(p, e));
  assert.deepEqual([targetOf(p, a), p.misfiled], [bar, []]);                       // chat a claims nothing: it gets its own record
  assert.deepEqual(p.left.map(l => [l.id, l.reason]), [[b, 'its Session ID is not on a metadata line at the top of the summary']]);
});

test('41 Project and Repo lines are read at the top of a record and under "## Technical Details" only; "Repo: not ..." names no repo', t => {
  const h = mkHome(t), H = '# AI Chat Session\n- **Project:** src\n\n', S = '## Summary\nNothing changed.\n\n', not = 'Repositories not touched\n', repo = 'Repo: ~/src/foo\n';
  const rec = (name, text) => put(join(h.src, '.aichats', name, 'Opus-4.5--00.md'), H + text);
  h.repo('src', 'foo');
  [S + '### ' + not + repo, S + '## ' + not + repo, '### ' + not + repo + '\n' + S, 'Summary\n-------\nNothing.\n\n### ' + not + repo, '**' + not.trim() + '**\n- ' + repo + '\n' + S,
    '- **Repo:** not ~/src/foo\n\n' + S, S + '## Next Steps\n- Repo: ~/src/foo needs a rebase later\n', S + '## Technical Details\n### Left alone\n' + repo].forEach((text, i) => rec('2026-01-02-0' + (i + 1) + '-no', text));
  rec('2026-01-03-01-details', S + '### Notes\nx\n\n## Technical Details\n' + repo);
  rec('2026-01-03-02-top', '- **Repo:** ~/src/foo\n\n' + S);
  assert.deepEqual(h.plan().misfiled.map(m => basename(m.folder)).sort(), ['2026-01-03-01-details', '2026-01-03-02-top']);
});

test('42 a tool call whose result is an error or a denial gives no repo credit and makes no claim', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), err = (id, text) => u([{ type: 'tool_result', tool_use_id: id, is_error: true, content: text }]);
  const a = h.chat(foo, [...talk, { ...wr(join(bar, 'a.js')), id: 't1' }, err('t1', 'Permission denied for Write')]);
  put(join(foo, '.aichats', '2026-01-02-01-a', 'Opus-4.5--00.md'), '- **Project:** foo\n- **Session ID:** ' + a + '\n');
  // a shell command that was blocked never ran. One that ran and ended in an error still shows where the chat went; its
  // commit counts when more commands follow it (the push may be what failed), not when it is the last one on the line
  const cmd = 'cd ' + bar + ' && cd lib && git commit -am fix', exit1 = [{ type: 'text', text: 'Exit code 1\nerror' }];
  const b = h.chat(h.src, [...talk, { ...sh(cmd), id: 't2' }, err('t2', 'PreToolUse:Bash hook error: blocked')]);
  const c = h.chat(h.src, [...talk, { ...sh(cmd), id: 't3' }, err('t3', exit1)]);
  const d = h.chat(h.src, [...talk, { ...sh(cmd + ' && git push'), id: 't4' }, err('t4', exit1)]);
  // such a commit can say where a new record goes (chat d), but a record that is already filed never moves on it alone
  const e = h.chat(foo, [...talk, wr(join(foo, 'x.js')), { ...sh('cd ' + bar + ' && npm test && git commit -am fix && git push'), id: 't5' }, err('t5', exit1)]);
  put(join(foo, '.aichats', '2026-01-02-02-e', 'Opus-4.5--00.md'), '- **Project:** foo\n- **Session ID:** ' + e + '\n');
  const p = h.plan(), why = id => p.repos.flatMap(r => r.newSessions).find(s => s.id === id).reason;
  assert.deepEqual([p.misfiled, p.skipped.map(s => s.id), targetOf(p, b), targetOf(p, c), targetOf(p, d)], [[], [a, e], h.src, bar, bar]);
  assert.deepEqual(p.left.map(l => [l.id, l.to, l.reason]), [[e, bar, 'the other repo wins only by a commit on a command line that ended in an error']]);
  assert.deepEqual([/^cwd\/activity/.test(why(c)), /^deliverable/.test(why(d))], [true, true]);
});

test('43 a chat log with a field of the wrong type (a number for the model or a path, an empty content entry) does not end the run', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), file = (repo, id) => join(h.projects, repo.replace(/[^A-Za-z0-9]/g, '-'), id + '.jsonl');
  const f = file(foo, h.chat(foo, [...talk, wr(join(foo, 'a.js'))])), rows = readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  for (const r of rows) if (r.type === 'assistant') { r.message.model = 45; r.message.content.push(null, { type: 'tool_use', name: 'Write', input: { file_path: 7 } }, { type: 'tool_use', name: 'Read', input: { file_path: 7 } }); }
  writeFileSync(f, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  // a form the parser has no rule for: that one chat is listed and skipped, the rest of the run goes on
  const g = file(bar, h.chat(bar, [...talk, wr(join(bar, 'b.js'))])); writeFileSync(g, readFileSync(g, 'utf8') + JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 5 }] } }) + '\n');
  for (const flags of [[], ['--json'], ['--apply']]) { const r = h.run(...flags); assert.equal(r.status, 0, r.out); assert.match(r.stderr, /chat log skipped[^\n]*bar/); }
  assert.deepEqual([records(foo).length, records(bar)], [1, []]);
});

test('44 one writer at a time: --apply stops while another run holds the lock, and takes over a lock whose run is gone', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), lock = join(h.home, '.claude', '.aichats-repair.lock');
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  writeFileSync(lock, String(process.pid));                                        // this test is alive: the lock is held
  let r = h.run('--apply');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Another repair run is writing/);
  assert.deepEqual([records(foo), existsSync(lock), h.plan().totals.create], [[], true, 1]);   // nothing written; a dry run needs no lock
  writeFileSync(lock, String(spawnSync(process.execPath, ['-e', '']).pid));          // a run that has ended
  r = h.run('--apply');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual([records(foo).length, existsSync(lock)], [1, false]);
});

test('45 ownership: a record in a .aichats deeper in the repo never moves; an old record a later chat edited is not that chat\'s; a chat that did not write the summary is no sure owner', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), work = [wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))], part = day() + '-02-part';
  const demo = put(join(foo, 'docs', 'example', '.aichats', day() + '-01-demo', 'Opus--00.md'), '# AI Chat Session: demo\n');
  const a = h.chat(foo, [...talk, ...work, wr(demo)]);
  put(join(foo, '.aichats', '2025-01-01-01-old', 'Opus--00.md'), '# AI Chat Session: old\n- **Project:** foo\n');   // no Session ID, from another day
  const b = h.chat(foo, [...talk, ...work, wr(put(join(foo, '.aichats', '2025-01-01-01-old', 'Opus--01.md'), 'exchange\n'))]);
  put(join(foo, '.aichats', part, 'Opus--00.md'), '# AI Chat Session: part\n- **Project:** foo\n');
  const c = h.chat(foo, [...talk, ...work, wr(put(join(foo, '.aichats', part, 'Opus--01.md'), 'exchange\n'))]);
  const p = h.plan();
  assert.deepEqual([p.misfiled, targetOf(p, b), p.skipped.map(s => s.id)], [[], bar, [a, c]]);   // chat b gets a record of its own
  assert.deepEqual(p.left.map(l => [l.id, l.reason.slice(0, 31)]), [[a, "it is not in the repo's own .ai"], [c, 'the chat edited a file in it bu']]);
  assert.equal(h.run('--apply', '--move-misfiled', '--commit').status, 0);
  assert.deepEqual([existsSync(demo), records(foo).sort(), records(bar).length, readFileSync(join(foo, '.aichats', '2025-01-01-01-old', 'Opus--00.md'), 'utf8')], [true, ['2025-01-01-01-old', part], 1, '# AI Chat Session: old\n- **Project:** foo\n']);
});

test('46 a record stays when the target repo git-ignores one of its files: a move would take that file out of version control', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), dir = join(foo, '.aichats', '2026-01-02-01-shot');
  const id = h.chat(foo, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))]);
  put(join(dir, 'Opus-4.5--00.md'), '- **Project:** foo\n- **Session ID:** ' + id + '\n'); put(join(dir, 'assets', 'screenshot.png'), 'png'); put(join(bar, '.gitignore'), '*.png\n');
  const p = h.plan();
  assert.deepEqual([p.misfiled, p.left.map(l => [l.id, /git-ignores 1 of its files/.test(l.reason)])], [[], [[id, true]]]);
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual([records(foo), records(bar)], [['2026-01-02-01-shot'], []]);
});

// ---------- which chats count ----------
test('6 one-prompt chat that wrote and committed is kept; one-prompt chat with no tool calls is dropped', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  const worked = h.chat(h.src, [u('add the flag to the tool'), wr(join(foo, 'a.js')), sh('cd ' + foo + ' && git add -A && git commit -m flag'), say('Done. The flag is added and committed in the foo repo.')]);
  h.chat(put(join(h.home, 'tmp-check', 'x'), '').replace(/.x$/, ''), [u('say ok'), say('ok')]);
  h.chat(foo, [u('is anything still running in here?'), sh('cd ' + foo + " && git status -sb; pgrep -af 'git commit|vitest'"), say('Nothing is running.')]);   // looked, did no work
  // setup commands, a finished background task and a message from another chat are not human turns
  h.chat(foo, [u('<command-name>/model</command-name>\n<command-message>model</command-message>'), u('<command-name>/effort</command-name>'), u('<task-notification>\n<task-id>b1</task-id>'),
    u('Another Claude session sent a message:\n<teammate-message teammate_id="x">hi</teammate-message>'), u('is the build green?'), say('Yes, the build is green.')]);
  // a loop run has only the machine prompt: its name comes from the last reply
  const afk = h.chat(foo, [u('# AFK Iteration Prompt\nYou are one iteration of an unattended build run.'), wr(join(foo, 't.js')), say('1. T002 is done and committed on the loop branch, nothing else is open.')]);
  const p = h.plan();
  assert.equal(p.totals.sessions, 2);
  assert.equal(targetOf(p, worked), foo);
  assert.equal(p.repos.flatMap(r => r.newSessions).find(s => s.id === afk).topic, 't002-done-committed');
});

test('12 a chat still running (last message minutes ago) is skipped', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))], { ageMin: 5 });
  const p = h.plan();
  assert.deepEqual([p.totals.sessions, p.totals.create, p.totals.stillRunning], [0, 0, 1]);
});

// ---------- writing ----------
test('9 --apply writes one record per missing chat; a second run plans zero creates', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  // the first message names another chat's log: the Topic line must not be read as this record's Session ID line
  const a = h.chat(foo, [u('check the transcript 11111111-1111-4111-8111-111111111111 \u2014 the parser drops the last row'), ...talk, wr(join(foo, 'a.js')), say('The parser bug is fixed and the last row is kept now.')]);
  h.chat(h.src, [...talk, wr(join(bar, 'b.js'))]);
  assert.equal(h.plan().totals.create, 2);
  put(join(h.home, '.claude', 'skills', 'spl-aichats', 'assets', 'aichats-README.md'), 'about\n');   // spl-aichats is installed: its README is copied in
  assert.equal(h.run('--apply').status, 0);
  assert.equal(readFileSync(join(foo, '.aichats', 'README.md'), 'utf8'), 'about\n');
  assert.equal(records(foo).length, 1);
  assert.equal(records(bar).length, 1);
  assert.deepEqual(records(h.src), []);
  const dir = join(foo, '.aichats', records(foo)[0]);
  const txt = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8');
  assert.match(txt, new RegExp('\\*\\*Session ID:\\*\\* ' + a));
  assert.match(txt, /\*\*Exchanges:\*\* 4/);
  assert.match(txt, /## Summary\nThe parser bug is fixed/);
  assert.match(txt, /\u2014 the parser drops/);                                     // the chat's own words are kept as typed
  const again = h.plan();
  assert.deepEqual([again.totals.create, again.totals.skip], [0, 2]);
});

test('10 --commit with another file already staged commits only .aichats', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  put(join(foo, 'other.txt'), 'half done'); h.git(foo, 'add', 'other.txt');
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  assert.equal(h.run('--apply', '--commit').status, 0);
  const committed = h.git(foo, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
  assert.ok(committed.length >= 2 && committed.every(f => f.startsWith('.aichats/')), committed.join(' '));
  assert.equal(h.git(foo, 'diff', '--cached', '--name-only').trim(), 'other.txt');
});

test('13 --commit for ~/src commits inside the nested .aichats repo', t => {
  const h = mkHome(t), inner = h.repo('src', '.aichats');
  h.chat(h.src, talk);
  assert.equal(h.run('--apply', '--commit').status, 0);
  assert.equal(h.git(inner, 'log', '--format=%s').trim().split('\n').length, 2);   // init + the records
  assert.equal(h.git(inner, 'status', '--porcelain').trim(), '');
});

test('11 INDEX.md with one marker missing is left untouched', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo');
  const index = put(join(foo, '.aichats', 'INDEX.md'), '# My notes on $1 and $&\n\n- old entry\n\n<!-- ai-chats:auto:end -->\n');
  const before = readFileSync(index, 'utf8');
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  const r = h.run('--apply');
  assert.equal(r.status, 0);
  assert.equal(records(foo).length, 1);
  assert.equal(readFileSync(index, 'utf8'), before);
  assert.match(r.out, /one auto marker without its pair/);
  // with the marker put back, a --repo run rebuilds the index and commits it, though it writes no new record
  writeFileSync(index, before.replace('- old entry', '<!-- ai-chats:auto:start -->\n- old entry')); chmodSync(index, 0o600);
  assert.equal(h.run('--apply', '--commit', '--repo', foo).status, 0);
  assert.match(readFileSync(index, 'utf8'), new RegExp(records(foo)[0]));
  if (process.platform !== 'win32') assert.equal(statSync(index).mode & 0o777, 0o600);   // the rebuilt index keeps its mode
  assert.equal(h.git(foo, 'status', '--porcelain', '--', '.aichats').trim(), '');
});

test('22 --rehome-orphans leaves a folder whose name is taken in the target repo and says so', t => {
  const h = mkHome(t), bar = h.repo('src', 'bar');
  const id = h.chat(h.src, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))]);
  const orphan = put(join(h.home, '.aichats', '2026-01-02-01-dup', 'Opus--00.md'), '- **Session ID:** ' + id + '\n');
  put(join(bar, '.aichats', '2026-01-02-01-dup', 'y.md'), 'another chat\n');
  const r = h.run('--apply', '--rehome-orphans');
  assert.match(r.out, /rehome skipped, name taken/);
  assert.match(r.out, /0 folders moved, 1 could not/);
  assert.ok(existsSync(orphan));
});

test('14 --repo takes a trailing slash, a subfolder or a git-ignored subfolder, and refuses a folder outside any repo', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  h.chat(foo, [...talk, wr(put(join(foo, 'lib', 'a.js'), ''))]);
  h.chat(bar, [...talk, wr(join(bar, 'b.js'))]);
  put(join(foo, '.gitignore'), 'dist/\n'); mkdirSync(join(foo, 'dist'));
  for (const arg of [foo + '/', join(foo, 'lib'), join(foo, 'dist')]) {
    const p = h.plan('--repo', arg);
    assert.deepEqual([p.totals.create, p.repos.map(r => r.root)], [1, [foo]]);
  }
  mkdirSync(join(h.home, 'loose'));
  assert.notEqual(h.run('--repo', join(h.home, 'loose')).status, 0);
});

test('47 a move needs a sure owner in a real repo: not a record in a folder git does not know, not a summary the chat only changed, not a win made of failed commits, not a record whose Repository section names a second repo', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), work = [wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))], same = day() + '-03-same';
  const demo = put(join(h.home, 'backup', '.aichats', day() + '-01-demo', 'Opus--00.md'), '# AI Chat Session: demo\n');
  const a = h.chat(foo, [...talk, ...work, wr(demo)]);
  // a copied submodule: its .git file points at a parent that is gone
  put(join(h.home, 'copy', '.git'), 'gitdir: /nowhere/.git/modules/copy\n');
  const stale = put(join(h.home, 'copy', '.aichats', day() + '-01-stale', 'Opus--00.md'), '# AI Chat Session: stale\n');
  const a2 = h.chat(foo, [...talk, ...work, wr(stale)]);
  // a Write over a summary that was there (the result says update) does not make the chat its owner
  const typo = put(join(foo, '.aichats', day() + '-02-typo', 'Opus--00.md'), '# AI Chat Session: typo\n- **Project:** foo\n');
  const b = h.chat(foo, [...talk, ...work, { ...wr(typo), update: true }]);
  // the chat made a summary in bar, then edited one in foo whose folder has the same name: that does not make foo's record its own
  const other = put(join(foo, '.aichats', same, 'Opus--00.md'), '# AI Chat Session: same\n- **Project:** foo\n');
  const b2 = h.chat(foo, [...talk, ...work, wr(join(bar, '.aichats', same, 'Opus--00.md')), { type: 'tool_use', name: 'Edit', input: { file_path: other, old_string: 'a', new_string: 'b' } }]);
  // the chat's own summary was written in a work folder that is gone; a record with the same name in the repo is not surely its own
  const sub = put(join(foo, '.aichats', day() + '-04-sub', 'Opus--00.md'), '# AI Chat Session: sub\n- **Project:** foo\n');
  const b3 = h.chat(foo, [...talk, ...work, wr(join(foo, 'docs', '.aichats', day() + '-04-sub', 'Opus--00.md'))]);
  // one file in bar and two commits there on lines that ended in an error: bar is ahead of foo's two files only with those commits
  const push = i => [{ ...sh('git -C ' + bar + ' commit -am fix && git -C ' + bar + ' push'), id: 'p' + i }, u([{ type: 'tool_result', tool_use_id: 'p' + i, is_error: true, content: [{ type: 'text', text: 'Exit code 1\nerror' }] }])];
  const c = h.chat(foo, [...talk, wr(join(foo, 'x.js')), wr(join(foo, 'y.js')), wr(join(bar, 'z.js')), ...push(1), ...push(2)]);
  put(join(foo, '.aichats', '2026-01-02-01-c', 'Opus--00.md'), '- **Project:** foo\n- **Session ID:** ' + c + '\n');
  const two = put(join(h.src, '.aichats', '2026-01-05-01-two', 'Opus--00.md'), '# AI Chat Session: two\n- **Project:** foo\n\n## Repository\n- **Repo:** ~/src/bar\n');
  put(join(h.src, '.aichats', '2026-01-05-02-bare', 'Opus--00.md'), '# AI Chat Session: bare\n- **Project:** foo\n\n## Repository\n- **Repo:** bar\n');
  h.repo('src', 'baz api'); h.repo('src', 'api');   // "~/src/baz api" must not be read as the repo "api"
  put(join(h.src, '.aichats', '2026-01-05-03-miss', 'Opus--00.md'), '# AI Chat Session: miss\n- **Project:** ~/src/baz api\n');
  const p = h.plan(), why = Object.fromEntries(p.left.map(l => [l.id || basename(l.folder), l.reason.slice(0, 30)]));
  assert.deepEqual([p.misfiled, why], [[], { [a]: 'it is in a folder that is no g', [a2]: 'git does not know ~/copy as a ', [b]: 'the chat edited a file in it b', [b2]: 'the chat edited a file in it b', [b3]: 'it was written in a work folde', [c]: 'the other repo wins only by a ',
    '2026-01-05-01-two': 'its Project and Repo lines nam', '2026-01-05-02-bare': 'its Project and Repo lines nam', '2026-01-05-03-miss': 'its Project or Repo line also ' }]);
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual([existsSync(demo), existsSync(stale), existsSync(typo), existsSync(other), existsSync(sub), existsSync(two), records(bar)], [true, true, true, true, true, true, []]);
});

test('48 git settings left in the shell (GIT_DIR, GIT_WORK_TREE) do not send a commit to another repo; a move changes only the project on a Project line that holds more', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  put(join(bar, '.aichats', 'INDEX.md'), 'x\n');   // not committed in bar: a commit that lands there would take it
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  const m = h.chat(h.src, [...talk, wr(join(foo, 'b.js'))]), text = '- **Project:** src | Branch: feature/42 | Ticket: ABC-123\n- **Session ID:** ' + m + '\n';
  put(join(h.src, '.aichats', '2026-01-02-01-m', 'Opus--00.md'), text);
  const r = spawnSync(process.execPath, [ENGINE, '--projects', h.projects, '--apply', '--move-misfiled', '--commit'], { env: { ...h.env, GIT_DIR: join(bar, '.git'), GIT_WORK_TREE: bar }, cwd: h.home, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const count = d => h.git(d, 'rev-list', '--count', 'HEAD').trim();
  assert.deepEqual([count(bar), count(foo), records(foo).length, readFileSync(join(foo, '.aichats', '2026-01-02-01-m', 'Opus--00.md'), 'utf8')], ['1', '2', 2, text.replace('src |', 'foo |')]);
});

// ---------- commits, secrets, --repo and orphans ----------
const filed = (h, repo, name, id, extra = '') => put(join(repo, '.aichats', name, 'Opus--00.md'), '- **Project:** x\n- **Session ID:** ' + id + '\n' + extra);
const hook = repo => { const f = put(join(repo, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n'); chmodSync(f, 0o755); return f; };
const lines = r => r.out.split('\n').filter(l => l.startsWith('committed: ')).map(l => l.slice(11)).sort();

test('49 one "committed:" line per repo that was committed: not a blocked repo, not a failed commit; a later run commits what is still waiting', posix, t => {
  const h = mkHome(t), [foo, bar, baz] = ['foo', 'bar', 'baz'].map(n => h.repo('src', n));
  for (const r of [foo, bar, baz]) h.chat(r, [...talk, wr(join(r, 'a.js'))]);
  mkdirSync(join(h.home, 'else')); symlinkSync(join(h.home, 'else'), join(bar, '.aichats')); const f = hook(baz);
  assert.deepEqual(lines(h.run('--apply', '--commit')), [foo]);
  rmSync(f);
  assert.deepEqual([lines(h.run('--apply', '--commit', '--repo', baz)), log(h, baz), h.git(baz, 'status', '--porcelain').trim()], [[baz], 2, '']);
  assert.ok(!existsSync(join(h.home, '.claude', '.aichats-repair.pending.json')));
});

test('50 secrets: a new record, its folder name, the index and the plan never hold one; a filed record that holds one is not moved, not committed, and listed by path only', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), x = 'Ab1'.repeat(12);
  const bad = ['ghp_' + x, 'github_pat_' + x, 'sk-' + x, 'AKIA' + 'ABCD1234'.repeat(2), 'xoxb-' + x, 'DB_PASSWORD="' + x + '"', 'token=' + x, '-----BEGIN RSA PRIVATE KEY-----\n' + x + '\n-----END RSA PRIVATE KEY-----'];
  for (const s of bad) h.chat(foo, [u('use this value for the login: ' + s), ...talk, wr(join(foo, 'a.js')), say('The login works now and it reads this value: ' + s + ' from the file.')]);
  h.chat(foo, [u('the token: $API_TOKEN_FROM_ENV is read from the shell'), ...talk, wr(join(foo, 'a.js'))]);   // a variable name is no secret
  const id = h.chat(foo, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))]);
  filed(h, foo, '2026-01-02-01-old', id); put(join(foo, '.aichats', '2026-01-02-01-old', 'Opus--01.md'), 'key ghp_' + x + '\n');
  const p = h.run('--json'), r = h.run('--apply', '--move-misfiled', '--commit'), ai = join(foo, '.aichats');
  assert.deepEqual(JSON.parse(p.stdout).left.map(l => [l.id, l.reason]), [[id, 'a file in it looks like it holds a secret']]);
  const text = p.out + r.out + readdirSync(ai).join() + readFileSync(join(ai, 'INDEX.md'), 'utf8') + records(foo).filter(n => !/old$/.test(n)).map(n => readdirSync(join(ai, n)).map(f => readFileSync(join(ai, n, f), 'utf8')).join('')).join('');
  assert.deepEqual([text.includes(x), text.includes('ABCD1234'), text.includes('$API_TOKEN_FROM_ENV'), /\[removed: looks like a secret\]/.test(text)], [false, false, true, true]);
  assert.deepEqual([records(bar), records(foo).length, h.git(foo, 'ls-files').includes('01-old')], [[], bad.length + 2, false]);
});

test('51 --commit takes only what the engine wrote: other changes in .aichats stay as they were', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), note = put(join(foo, '.aichats', '2026-01-02-01-mine', 'Opus--00.md'), 'one\n');
  h.git(foo, 'add', '.aichats'); h.git(foo, 'commit', '-q', '-m', 'mine');
  writeFileSync(note, 'two\n'); put(join(foo, '.aichats', 'draft.md'), 'draft\n'); put(join(foo, '.aichats', 'staged.md'), 'staged\n'); h.git(foo, 'add', '.aichats/staged.md');
  h.chat(foo, [...talk, wr(join(foo, 'a.js'))]);
  assert.deepEqual(lines(h.run('--apply', '--commit')), [foo]);
  assert.equal(h.git(foo, 'status', '--porcelain').trimEnd(), 'A  .aichats/staged.md\n M .aichats/2026-01-02-01-mine/Opus--00.md\n?? .aichats/draft.md'.split('\n').sort((a, b) => (a[0] === '?') - (b[0] === '?') || (a.slice(3) < b.slice(3) ? -1 : 1)).join('\n'));
});

test('52 --repo never moves a record in or out of the repo, it only lists it', t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  filed(h, foo, '2026-01-02-01-a', h.chat(foo, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))]));
  for (const r of [foo, bar]) {
    assert.equal(h.plan('--repo', r).totals.misfiled, 1);
    assert.match(h.run('--apply', '--move-misfiled', '--commit', '--repo', r).out, /a --repo run only lists it/);
  }
  assert.deepEqual([records(foo), records(bar)], [['2026-01-02-01-a'], []]);
});

test('53 a file saved at the old path while a record is being moved is not lost', posix, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar'), old = join(foo, '.aichats', '2026-01-02-01-a');
  filed(h, foo, '2026-01-02-01-a', h.chat(foo, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))]));
  h.env.NODE_OPTIONS = '--require ' + put(join(h.home, 'late.cjs'), "const fs = require('fs'), cp = fs.cpSync; fs.cpSync = (...a) => { cp(...a); fs.mkdirSync('" + old + "', { recursive: true }); fs.writeFileSync('" + old + "/late.md', 'late'); }; require('module').syncBuiltinESMExports();");
  assert.equal(h.run('--apply', '--move-misfiled').status, 0);
  assert.deepEqual([records(bar), readFileSync(join(old, 'late.md'), 'utf8')], [['2026-01-02-01-a'], 'late']);
});

test('54 the repo a record left is committed only after the repo it went to holds it in a commit', posix, t => {
  const h = mkHome(t), foo = h.repo('src', 'foo'), bar = h.repo('src', 'bar');
  filed(h, foo, '2026-01-02-01-a', h.chat(foo, [...talk, wr(join(bar, 'a.js')), wr(join(bar, 'b.js'))]));
  h.git(foo, 'add', '.aichats'); h.git(foo, 'commit', '-q', '-m', 'record'); const f = hook(bar);
  const r = h.run('--apply', '--move-misfiled', '--commit');
  assert.match(r.out, /commit failed in [^\n]*bar/); assert.match(r.out, /01-a was moved out, and [^\n]*bar has not committed it yet/);
  assert.deepEqual([lines(r), log(h, foo), log(h, bar), records(bar)], [[], 2, 1, ['2026-01-02-01-a']]);
  rmSync(f);
  assert.deepEqual([lines(h.run('--apply', '--commit')), log(h, foo), log(h, bar)], [[bar, foo], 3, 2]);
  assert.deepEqual([h.git(foo, 'ls-files').includes('01-a'), h.git(foo, 'status', '--porcelain').trim(), h.git(bar, 'status', '--porcelain').trim()], [false, '', '']);
});

test('55 --rehome-orphans moves nothing when its backup fails or does not match', posix, t => {
  const h = mkHome(t), bar = h.repo('src', 'bar'), id = h.chat(bar, [...talk, wr(join(bar, 'a.js'))]), name = '2026-01-02-01-o', backups = join(h.home, '.claude', '.ai-chats-orphan-backups');
  filed(h, h.home, name, id); put(backups, 'a file is in the way');
  assert.match(h.run('--apply', '--rehome-orphans').out, /no good backup/);
  rmSync(backups);
  h.env.NODE_OPTIONS = '--require ' + put(join(h.home, 'short.cjs'), "const fs = require('fs'), cp = fs.cpSync; fs.cpSync = (a, b, o) => { cp(a, b, o); fs.writeFileSync(b + '/Opus--00.md', ''); }; require('module').syncBuiltinESMExports();");
  assert.match(h.run('--apply', '--rehome-orphans').out, /the backup does not match/);
  assert.deepEqual([records(h.home), records(bar)], [[name], []]);
  delete h.env.NODE_OPTIONS;
  assert.equal(h.run('--apply', '--rehome-orphans').status, 0);
  assert.deepEqual([records(h.home), records(bar)], [[], [name]]);
});

test('56 --rehome-orphans needs a dated folder whose one summary names one chat at the top', t => {
  const h = mkHome(t), bar = h.repo('src', 'bar'), id = h.chat(bar, [...talk, wr(join(bar, 'a.js'))]), ai = join(h.home, '.aichats');
  filed(h, h.home, 'notes', id);
  put(join(ai, '2026-01-02-01-mention', 'Opus--00.md'), '# x\n\n## Summary\nWe talked about ' + id + '\n');
  put(join(ai, '2026-01-02-02-loose', 'x.md'), '- **Session ID:** ' + id + '\n');
  filed(h, h.home, '2026-01-02-03-two', id); put(join(ai, '2026-01-02-03-two', 'B--00.md'), '- **Session ID:** ' + id + '\n');
  assert.match(h.run('--apply', '--rehome-orphans').out, /0 folders moved, 4 could not/);
  assert.deepEqual([readdirSync(ai).length, records(bar)], [4, []]);
});
