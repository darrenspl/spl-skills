# spl-tech-stack

**Answers "what should I build this with" once, writes the answer into your
repo, and stops you from re-answering it every project.**

New developers lose an enormous amount of time to a question that has no right
answer: which framework, which database, which host. You read six blog posts,
pick one, and then re-read the same six posts four months later on the next
project.

This skill hands you a written default for every layer, with the reason next to
it and an alternative you are expected to consider. Then it writes those
choices into your repository as `docs/tech-stack.md`, so the decision is
recorded and your AI assistant reads it in every future session.

---

## Quick start

```
/spl-tech-stack
```

Prints a one-screen summary of the recommended stack.

```
/spl-tech-stack apply
```

Detects what kind of project you are in and writes `docs/tech-stack.md`.

```
/spl-tech-stack why database
```

Explains one pick, its reason, and when the alternative is better.

---

## These are recommendations, not rules

This matters enough to say twice. Nothing in this skill is a requirement.

If your employer runs React, use React. If your team is on AWS, use AWS. If you
already know Django and want to ship this weekend, ship it in Django. The skill
will write your choice down and note that it differs from the reference, with
no argument and no lecture.

The thing being taught is not "use PostgreSQL". It is **have a default, write
it down, and stop spending your attention there.** The specific tools will be
different in three years. The habit will not be.

---

## What you get

**A summary you can read in thirty seconds.** Twelve layers, one line each.

**A full reference of about 800 lines** covering language, frontend, database,
auth, AI integration, deployment, monitoring, testing, mobile, desktop, and
command line tools. Every section has the pick, the actual reason, the
alternatives, and where the reference file has one, the honest argument against
its own recommendation. The frontend section explains why React might be the
better call for you. The deployment section gives you a full "just use a
platform" path.

**A `docs/tech-stack.md` in your repo** listing your project's real choices,
not the reference's. Rows the project does not need are dropped. A Python
command line tool gets no frontend row.

**A drift check.** `check` compares three things: what the reference suggests,
what your document claims, and what is actually in your `package.json`. That
last gap is the one that bites. A stack document saying Drizzle while the code
imports Prisma is worse than no document at all.

---

## Why write it down at all

Three reasons, in order of how much they will matter to you.

**Your AI assistant reads it.** A `docs/tech-stack.md` in the repo means every
future session starts knowing your project runs PostgreSQL and Drizzle. Without
it, the assistant guesses, and it usually guesses the most common thing on the
internet rather than the thing in your repo.

**You will forget.** Six months from now you will not remember whether you
picked Valkey over Redis for a real reason or because it was the first search
result. Write the reason down while you still have it.

**It ends the argument.** When somebody shows you a shiny new tool, having the
current answer in writing changes the question from "is this good" to "is this
better than what we chose, for a reason we can name". That is a much easier
question.

---

## What the reference actually recommends

The short version, current as of version 1.0:

| Layer | Pick |
|---|---|
| Language | TypeScript, strict mode |
| Runtime | Bun, with Node as fallback |
| Frontend | SvelteKit + Tailwind + shadcn |
| Database | PostgreSQL + pgvector |
| ORM | Drizzle |
| Auth | Better Auth |
| AI | OpenRouter as gateway, Ollama for local |
| Deploy | Docker Compose + Caddy on one server, or any platform you prefer |
| Testing | Vitest + Playwright |

The reasons are in the reference. Two of them are worth previewing, because
they carry the most weight for a solo developer:

**Strict TypeScript** catches a large share of AI coding mistakes at compile
time. When an assistant invents a property that does not exist, the build
fails instead of production failing. If you take one row from this document,
take that one.

**PostgreSQL with pgvector** puts your rows and your AI embeddings in the same
database. One thing to back up, one thing to monitor, one thing to learn, and
queries that join user records against semantic search in a single statement.
Most projects here need embeddings eventually.

---

## When not to use this

- **You already have a written stack.** Then you are done. Run `check` if you
  want, and ignore the rest.
- **You are working in someone else's codebase.** The stack is whatever they
  chose. Use `apply` only to write down what is already there.
- **You want to learn a specific tool.** Go learn it. The stack is for the
  projects where you do not care, so that your attention is free for the
  projects where you do.

---

## Common problems

**"It recommended SvelteKit but every job posting wants React."**
Use React. The reference says so itself in the frontend section. Every other
row still applies, and React plus PostgreSQL plus Drizzle plus Better Auth is
a completely coherent stack.

**"I do not want to run a server."**
Take the platform path. The deployment section covers Vercel, Railway, Render,
and Fly.io as a first-class option. You lose nothing else on the page.

**"`apply` wrote a frontend row into my command line tool."**
It misdetected the project type. Tell it what kind of project it is and run it
again, or edit the file. The file is yours.

**"The check says I differ from the reference."**
That is information, not an error. Differing on purpose is the expected
outcome. The only bucket worth acting on is "documented but not installed",
where your document and your code disagree.

---

## Files

| Path | What it is |
|---|---|
| `SKILL.md` | Instructions the model follows |
| `references/recommended-stack.md` | The stack. About 800 lines. Read this one directly if you want the full argument |
| `assets/tech-stack.template.md` | What `apply` writes into your repo |
| `spl-tech-stack.html` | This page, formatted for reading in a browser |
