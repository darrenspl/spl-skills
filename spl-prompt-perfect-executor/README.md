# spl-prompt-perfect-executor

Give it a rough ask. It rewrites the ask into a sharp prompt, runs that prompt, checks the
result, and hands you the finished thing. You only see the prompt if you ask for it or are
likely to rerun it.

## Install

Copy this folder to `~/.claude/skills/spl-prompt-perfect-executor/` and start a new Claude
Code session. It needs no other skill and has no scripts.

You can also zip the folder and upload it to a chat app that supports skills. It uses what the
session has, such as a project folder or a shell, and does without what is missing.

## How to run it

In Claude Code:

```
/spl-prompt-perfect-executor turn onboarding.md into something a new hire can actually follow
```

Anywhere else, ask for it by name:

```
Use spl-prompt-perfect-executor: turn onboarding.md into something a new hire can actually follow
```

## How it works

1. **Optimize.** It writes a sharp prompt and 3 to 5 acceptance criteria in a private note.
2. **Execute.** It runs the prompt and makes the thing. If you have a skill for that file type,
   it uses it.
3. **Gate.** It checks the result against the criteria and tells you what passed.

Small asks skip this. A rename, a one-line answer, or a single command just gets done. If it
touched a file, it still checks the file.

## Where the result lands

- **The file** goes in your project, at a path you would guess: `docs/` for documents, the
  normal source directory for code. With no project folder, it hands you the file or puts the
  content in its reply.
- **Commits** happen only when you or your project's instructions ask for them. The same goes
  for a push. If a push could deploy or publish, it gives you the command instead.
- **The working note** stays in a scratch directory, not beside your file. With no place to
  keep it, it prints the criteria.

A short answer gets no file.

## What it will not do

- **Ask you questions.** It fills gaps in format, tone, length, and structure with labeled
  assumptions. They come first in the reply, so you can catch a wrong turn early. Claude Code's
  own permission prompts still work as usual.
- **Send or deploy.** For an email, a message, a deploy, or a restart, it builds the whole thing
  and gives you the draft or the one command that fires it.
- **Guess a target.** It never infers a recipient, host, branch, production URL, or account.
- **Invent facts.** Numbers, dates, prices, and paths come from your message, a source it read,
  or a command it ran. An unknown value shows up as a visible gap.
- **Say done without a check.** It ends with a line such as `Verified: 3 of 3 criteria pass`,
  plus the evidence. If it could not check something, it says so.
- **Add scope.** A size you name is a limit. Past about five files, it builds the first complete
  slice and names the rest.

## When not to use it

- You want to approve the plan first. This skill does not wait for approval. Use
  `/spl-grillme` if you have it, or ask for a plan.
- You want a prompt to reuse. Ask for the prompt itself.
- The ask is a whole project, not one deliverable.
- You do not know what you want yet. This skill will decide for you.

## If something comes back wrong

Reply with the correction in plain words. It fixes the same file and does not leave `-v2` copies.
