# The Solo Stack

A recommended technology stack for one developer, or a team of two or three,
building web applications with an AI coding assistant doing most of the typing.

**Read this first.** Every row below is a default, not a rule. The value is not
in these specific tools. The value is in having *a* default so you stop
re-deciding the same nine questions on every new project. If your job mandates
React, use React. If your company runs on AWS, use AWS. Take the shape of this
document and fill it with your own answers.

| Field | Value |
|---|---|
| Version | 1.0 |
| Written | 2026-08-27 |
| Status | Recommendation |
| Audience | Solo developers and small teams |

---

## Table of contents

1. [Who this is for](#who-this-is-for)
2. [The short version](#the-short-version)
3. [The principles behind the picks](#the-principles-behind-the-picks)
4. [Pick by project type](#pick-by-project-type)
5. [Language and tooling](#language-and-tooling)
6. [Frontend](#frontend)
7. [Database](#database)
8. [Authentication](#authentication)
9. [AI and LLM integration](#ai-and-llm-integration)
10. [Deployment](#deployment)
11. [Observability](#observability)
12. [Testing](#testing)
13. [Mobile, desktop, CLI](#mobile-desktop-cli)
14. [What it costs](#what-it-costs)
15. [What was considered and passed over](#what-was-considered-and-passed-over)
16. [The new tool filter](#the-new-tool-filter)
17. [Version floors](#version-floors)
18. [Environment variable template](#environment-variable-template)

---

## Who this is for

**One developer, or a very small team**, where an AI coding assistant writes
most of the actual code. Your job is architecture, planning, review, and
knowing when the assistant is wrong. Not typing.

**Web first.** Almost everything starts as a web app. Some of it later grows a
desktop build or a phone build.

**You want to own your data and your bill.** You would rather run a server than
sign up for a platform that can triple its price or change its terms next
quarter. If that is not you, swap the deployment section for Vercel or Railway
and keep everything else.

**Most projects have an AI feature in them.** Semantic search, embeddings, a
chat surface, document processing. That single fact drives the database pick
more than anything else on this page.

**Not enterprise.** No SOC 2 auditor is reading your architecture diagram. If
one is, this document is not for you.

---

## The short version

| Layer | Recommended | Why | Reasonable swap |
|---|---|---|---|
| Language | TypeScript, strict mode | Types catch AI mistakes at compile time, before you run anything | Python if the project is mostly data or machine learning |
| Runtime | Bun 1.1+ | Fast, and it is runtime, bundler, test runner, and package manager in one binary | Node.js 22+ when a library will not cooperate |
| Frontend | SvelteKit 5 | Less code per feature, smaller bundles, less to review | React or Next.js if your job or your team requires it |
| Styling | Tailwind CSS + shadcn | AI writes Tailwind classes reliably. shadcn components live in your repo, not in node_modules | Plain CSS on a small site |
| Backend | SvelteKit API routes | One project, one deploy, one set of types | Hono or FastAPI when several clients share one API |
| Database | PostgreSQL 16 + pgvector | Relational rows and vector embeddings in one database, one backup, one thing to learn | SQLite for a local tool. PocketBase for a throwaway prototype |
| ORM | Drizzle | Native pgvector support, SQL-like syntax, no code generation step | Prisma if you do not need vectors |
| App auth | Better Auth | TypeScript first, works with SvelteKit and Drizzle out of the box | Auth.js, Clerk, or your platform's built-in auth |
| AI gateway | OpenRouter | One API key reaches Claude, GPT, Gemini, and the rest. Switching models is a string change | Call Anthropic or OpenAI directly if you only ever use one |
| Local AI | Ollama | No per-token cost, nothing leaves your machine | Skip it if you do not need offline or private inference |
| Reverse proxy | Caddy v2 | HTTPS certificates renew themselves. The config file is about six lines | Nginx or Traefik if you already know one |
| Git and CI | Forgejo, or GitHub | Forgejo self-hosts and speaks GitHub Actions syntax. GitHub is free and everyone knows it | Either. Pick one and stop thinking about it |
| Deployment | SSH + Docker Compose | You can read the whole thing. No platform to debug | Vercel, Railway, Fly.io, or Render if you would rather pay to skip this |
| Testing | Vitest + Playwright | Fast unit tests, real browser tests | Jest and Cypress work, they are just slower |
| Lint and format | Biome | One tool, one config, very fast | ESLint plus Prettier, the older standard |
| Email | Mailgun or Postmark, over HTTP | Deliverability is somebody else's job. Use the HTTP API, not SMTP | Resend, SendGrid, Amazon SES |
| Project tracking | A kanban board you will actually open | Planka self-hosts and is light. Linear and Trello are fine | Issues in your git host, if the project is small |
| Desktop | Tauri 2 | About 5 MB instead of 120 MB | Electron when a library forces it |
| Mobile | Capacitor 7 wrapping a static build | One codebase reaches web, iOS, and Android | React Native or Flutter for a real native feel |
| Static site | Astro | Ships almost no JavaScript | Any static site generator |
| CLI tool | Python + Typer + Rich | Fastest thing to write | Go for a single binary, Rust when speed matters |

---

## The principles behind the picks

These matter more than the table. The table will be stale in two years. These
will not.

1. **One default per question.** The cost of re-deciding is higher than the cost
   of a slightly wrong default.
2. **Boring beats clever.** You will read this code at 3am with a customer
   waiting. Boring is a feature.
3. **One language across the whole app** where you can manage it. The AI
   assistant gets better, and so do you.
4. **Start as one program.** Split it into services when something actually
   forces you to, and not one day earlier.
5. **Own your data.** Whatever you pick, you should be able to export
   everything and leave.
6. **Prefer open source** for anything you would be stuck without. Products get
   sold, priced up, and shut down.
7. **Write the project context down.** A `CLAUDE.md` in the repo root, a `docs/`
   folder, an architecture decision record for anything you argued about. This
   is the memory your assistant does not have between sessions.
8. **Types are not optional** when a machine writes your code. Strict TypeScript
   catches a large share of AI mistakes before you ever run the program.

---

## Pick by project type

```
What are you building?

├── A page that does not change per visitor
│     Astro + Tailwind, deployed to any static host
│
├── A web app
│   ├── Prototype or one-person tool
│   │     SvelteKit + PostgreSQL + Better Auth + Docker Compose
│   ├── A product with paying users
│   │     Same, plus Drizzle migrations, backups, and error tracking
│   └── Several clients hitting one API
│         SvelteKit for the UI, Hono for the API, PostgreSQL underneath
│
├── An API with no UI
│   ├── Machine learning in the request path
│   │     FastAPI + SQLAlchemy 2.0
│   ├── Everything else
│   │     Hono, or SvelteKit API routes
│   └── Truly performance critical
│         Go standard library. This is rare. Be honest.
│
├── A phone app
│   ├── You already have the web app
│   │     Capacitor wrapping the static build
│   ├── It has to feel native
│   │     React Native with Expo
│   └── Heavy animation or graphics
│         Flutter
│
├── A desktop app
│   ├── Default
│   │     Tauri 2
│   └── A library only exists for Node
│         Electron
│
└── A command line tool
    ├── Fastest to write
    │     Python + Typer + Rich
    ├── A full screen terminal UI
    │     Python + Textual
    ├── Hand someone one file
    │     Go + Cobra
    └── Speed matters
          Rust + Clap
```

---

## Language and tooling

### Runtimes

| Purpose | Tool | Floor | Notes |
|---|---|---|---|
| JavaScript, preferred | Bun | 1.1+ | Much faster scripts and installs. Bundler and test runner included |
| JavaScript, fallback | Node.js | 22+ | Use when a package will not run under Bun |
| Python | Python | 3.12+ | Pair with the `uv` package manager, which is far faster than pip |

### TypeScript config

Every TypeScript project starts here:

```json
{
  "compilerOptions": {
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "noUncheckedIndexedAccess": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler"
  }
}
```

Strict mode is the single highest-value line in this document. When an AI
assistant invents a property that does not exist, or forgets that a value can
be null, strict mode fails the build instead of failing in production.

### Lint and format

| Purpose | TypeScript | Python |
|---|---|---|
| Linter | Biome 2.x | Ruff 0.8+ |
| Formatter | Biome | Ruff |
| Line length | 120 | 120 |
| Quotes | Double | Double |

Pick the settings once, commit the config, never discuss it again. The specific
values do not matter. Consistency does.

---

## Frontend

### Why SvelteKit is the recommendation

SvelteKit compiles your components away, so the browser downloads less and does
less work. In the public framework benchmarks it renders faster than React and
ships bundles a fraction of the size. Yahoo Finance, The New York Times,
Cloudflare, and IKEA run it in production.

The more practical reason for a solo developer: a SvelteKit component is
usually shorter than the React equivalent, and shorter code is faster to review.
When an assistant writes your code, review speed is your real limit.

### The honest counter-argument

AI models have seen far more React than Svelte. On unusual problems, React
answers come out more reliably. If you are new to both, or your job runs on
React, use React. You lose very little. Every other row on this page still
applies.

### The UI layer

- **Tailwind CSS.** Utility classes in the markup. Assistants generate them
  accurately because the class names are predictable.
- **shadcn** (`shadcn-svelte` or `shadcn/ui` for React). You copy the component
  source into your own repo instead of installing a package. You can edit it,
  it never breaks on an upstream release, and nothing is hidden from you.
- **Lucide** for icons. Pick two sizes and stick to them.

Pick a visual direction on day one and write it down in `docs/`. Two or three
colors, one font pairing, one spacing scale. Deciding this per screen is how
an app ends up looking like four apps.

---

## Database

### PostgreSQL, with the pgvector extension

PostgreSQL is 35 years old, boring, and correct. Use it.

The reason it wins for AI projects specifically is **pgvector**, an extension
that stores vector embeddings and searches them by similarity. Since most
projects here need embeddings eventually, having them in the same database as
your rows means one database to back up, one to monitor, one to learn, and
queries that join user records against semantic similarity in a single
statement.

| Purpose | Tool | Floor | Notes |
|---|---|---|---|
| Primary database | PostgreSQL | 16+ | The default. Deviating needs a reason you can write down |
| Vector search | pgvector | Latest | Handles tens of millions of vectors before a dedicated vector database earns its keep |
| ORM, TypeScript | Drizzle | Latest | Native pgvector, SQL-like syntax, no code generation |
| ORM, Python | SQLAlchemy | 2.0+ | With async support |
| Cache and job queue | Valkey + BullMQ | 7+ | Redis compatible, open governance |
| Throwaway prototype | PocketBase | Latest | SQLite and an admin UI in one binary |
| Local single-user tool | SQLite | 3.4x | No server to run. Do not talk yourself out of this |

**When a dedicated vector database earns its place:** roughly 50 million
vectors, or a hard requirement for sub-50ms results at high concurrency. Below
that, adding one is a second database to operate for no gain.

### Drizzle over Prisma

Drizzle has first-class pgvector support, so a similarity search is type-safe
ordinary code. Prisma makes you drop to raw SQL for any vector operation, which
defeats the point of the ORM. Drizzle also has no code generation step and a
7 KB runtime against Prisma's multi-megabyte query engine.

If your project has no vectors in it, Prisma is a perfectly good choice with
better documentation and a larger community.

### Schema example

```typescript
// src/lib/server/db/schema.ts
import { pgTable, serial, text, varchar, timestamp, index, vector } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("email_idx").on(table.email),
]);

export const documents = pgTable("documents", {
  id: serial("id").primaryKey(),
  content: text("content").notNull(),
  embedding: vector("embedding", { dimensions: 1536 }),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
]);
```

```typescript
// Similarity search, no raw SQL
import { cosineDistance } from "drizzle-orm";

const results = await db.select()
  .from(documents)
  .orderBy(cosineDistance(documents.embedding, queryVector))
  .limit(10);
```

### Looking at the data

| Tool | Where | Purpose |
|---|---|---|
| Drizzle Studio | Local development | Browses your schema using your own types. `bunx drizzle-kit studio` |
| pgAdmin | On the server, behind a login | The full admin console when you need one |
| TablePlus or DBeaver | Your laptop | A desktop client over an SSH tunnel, if you prefer that |

Any of the three is fine. Have at least one, because reading production data
through hand-written SQL in a terminal gets old fast.

---

## Authentication

Keep two questions apart. They have different answers.

### Who logs into the app you built

**Better Auth.** TypeScript first, works natively with SvelteKit and Drizzle,
handles email and password, social logins, sessions, and two-factor. It
replaced Lucia Auth, which the maintainer retired in 2025 while pointing at
Better Auth as the successor.

```typescript
// src/lib/server/auth.ts
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "./db";

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg" }),
  emailAndPassword: { enabled: true },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    },
  },
});
```

Clerk and Auth.js are fine alternatives. Clerk costs money and saves you a
weekend.

### Who logs into your own tools

If you self-host several services (a git server, a database console, a
dashboard), you will get tired of separate passwords for each. **Authentik**
gives all of them one login, over OAuth2 and OIDC. It is open source and
self-hosted.

Skip this entirely until you are running three or four internal services. It is
real work to set up and it solves a problem you may never have.

---

## AI and LLM integration

### Reaching a model

| Provider | Role | Notes |
|---|---|---|
| OpenRouter | Default gateway | One key and one API reach Claude, GPT, Gemini, Llama, and more. Changing model is changing a string |
| Anthropic or OpenAI direct | When you need a feature the gateway does not expose yet | Also slightly cheaper and slightly faster |
| Ollama | Local models | No per-token cost, nothing leaves the machine. Needs real memory, roughly 8 GB for a useful model |

The reason to start behind a gateway is not cost. It is that model prices and
model quality both move every few months, and you want changing your mind to be
a one-line edit rather than a refactor.

### Embeddings

- Store them in pgvector with an HNSW index.
- 1536 dimensions if you use OpenAI's `text-embedding-3-small`, 768 for most
  local sentence-transformer models.
- **Decide how you split documents before you build the ingestion pipeline.**
  Chunking quality sets a ceiling on retrieval quality that no amount of
  re-ranking later will lift.

### Search that actually works

Vector similarity alone will disappoint you. It finds things that mean roughly
the same, and misses exact terms, names, and codes. Run two searches and
combine them:

```
Query
 ├── pgvector similarity search  (finds meaning)
 └── PostgreSQL full text search (finds exact words and rare terms)
                 │
                 ▼
     combine the two ranked lists
     (reciprocal rank fusion: score each
      result by 1/(60 + its rank) in each
      list, then add the scores)
                 │
                 ▼
           final ranking
```

Both indexes live in the same PostgreSQL you already run:

```sql
CREATE INDEX idx_documents_embedding ON documents
  USING hnsw (embedding vector_cosine_ops);

CREATE INDEX idx_documents_fts ON documents
  USING gin (to_tsvector('english', content));
```

Rank fusion is worth understanding because it needs no score normalizing. Each
list contributes by position, not by raw score, so two searches on completely
different scales combine cleanly.

---

## Deployment

Two honest paths. Pick by whether you want to learn servers.

### Path A: a platform

Vercel, Railway, Render, or Fly.io. You connect a git repository, they build
and host it. Free or nearly free to start, and it will cost real money at
scale. If your goal is to ship a product and never think about Linux, take this
path and skip to [Testing](#testing).

### Path B: one server you control

One virtual private server, Docker Compose, and Caddy in front. This is the
recommendation, because for roughly the price of one platform's paid tier you
can run every project you own plus your own git server, and because you learn
how the internet actually works.

A mid-size machine runs very roughly $20 to $40 a month at the budget hosts
(check today's prices) and comfortably holds five applications, their
databases, a git server, and monitoring. Start smaller if you like. 2 vCPU and
8 GB runs two or three apps fine.

**The flow:**

```
git push  ->  CI runner builds an image  ->  runner SSHs to the server
          ->  docker compose up -d       ->  Caddy routes traffic to it
```

**Caddy** is the piece that makes this pleasant. It gets HTTPS certificates
automatically and renews them, with no cron job and nothing to remember:

```caddyfile
(security) {
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        X-Frame-Options "DENY"
        Referrer-Policy "strict-origin-when-cross-origin"
        -Server
    }
}

myapp.example.com {
    import security
    reverse_proxy myapp:3000
}
```

### Rules worth taking seriously

These are not a matter of style.

1. **`.env` never enters git.** Commit `.env.example` with empty values instead.
2. **Give every container an explicit `container_name`.** Across separate
   Compose files sharing a network, service names do not resolve between
   stacks. Only container names do. Skip this and your proxy stops finding your
   app for reasons that take an hour to see.
3. **Databases get no published ports and no place on the public network.** The
   app reaches the database over a private network. The internet does not reach
   it at all.
4. **Run migrations before the new image goes live**, not after.
5. **Pin image tags.** `latest` means "whatever happened to build last", which
   is not a thing you want in production.
6. **A separate password per service.** One leak should not become five.
7. **If a deploy fails partway through a migration, stop.** A human looks
   before anything retries. Automated retry over a half-applied migration is
   how data gets destroyed.
8. **Back up with `pg_dump` on a schedule, and restore from that backup once
   before you need to.** A backup you have never restored is a guess.

### Compose shape

```yaml
services:
  myapp:
    image: your-registry/myapp:v1.2.3      # pinned, not latest
    container_name: myapp                   # explicit, always
    restart: unless-stopped
    env_file: [.env]
    networks: [proxy, myapp-internal]
    depends_on: [myapp-db]
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/health"]
      interval: 30s
      timeout: 5s
      retries: 3
    security_opt: [no-new-privileges:true]
    cap_drop: [ALL]

  myapp-db:
    image: postgres:16-alpine
    container_name: myapp-db
    restart: unless-stopped
    env_file: [.env]
    volumes: [myapp_db_data:/var/lib/postgresql/data]
    networks: [myapp-internal]              # not on proxy, no ports published
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U myapp"]
      interval: 30s
      timeout: 5s
      retries: 3

volumes:
  myapp_db_data:

networks:
  proxy: { external: true }
  myapp-internal: { internal: true }
```

### Git hosting and CI

**GitHub** is free, everybody knows it, and GitHub Actions works. Nothing is
wrong with it.

**Forgejo** is the self-hosted option. It looks like GitHub, its Actions are
GitHub Actions compatible, and it is governed by a German nonprofit rather than
a company, which is the reason it exists at all: Gitea, the project it forked
from, was handed to a for-profit company in 2022 without asking its
contributors.

Either is fine. Choose on whether you want to own the server.

---

## Observability

When something breaks at 2am you need three answers: what happened, when it
started, and whether it is still happening. Logs, metrics, and a health check.

| Tool | Answers | Memory |
|---|---|---|
| Uptime Kuma | Is it up? Alerts you when it is not | ~150 MB |
| Loki + Grafana | What did it print? | 700 MB to 1.5 GB |
| Prometheus | What did the numbers do? | 500 MB to 1 GB |
| GlitchTip or Sentry | What exception did users hit? | ~300 MB self-hosted |
| Umami | How many people came, without tracking them | 200 to 300 MB |

**Start with Uptime Kuma and error tracking.** Those two catch most of what
actually wakes you up, cost almost nothing, and take twenty minutes. Add
metrics and log aggregation when you have a problem they would have solved.

Hosted alternatives (Sentry's own service, Better Stack, Axiom) have generous
free tiers and no server to run. Perfectly reasonable.

Make it a habit: every new service gets a health check monitor on the day it
launches, not the week after it first goes down.

---

## Testing

| Kind | Tool | Target |
|---|---|---|
| Browser, end to end | Playwright | The paths that make you money |
| Unit, TypeScript | Vitest | 80% of the logic that is not glue |
| Unit, Python | pytest | Same |
| API | Playwright or Supertest | Every endpoint |

Playwright over Cypress: faster, real cross-browser, and models understand its
API well enough to write usable tests unprompted.

### Testing when an assistant writes the code

1. The assistant writes the feature.
2. The assistant writes tests for the feature.
3. **You read both.** This step is not optional and it is the whole job.
4. CI runs the tests on every push.
5. Later changes cannot quietly break earlier work.

**The failure mode to watch for:** when a test fails, an assistant will
sometimes "fix" it by editing the assertion instead of the code. Read every
diff that touches a test file. The test was often right and the code was wrong.

---

## Mobile, desktop, CLI

### Desktop: Tauri 2

Tauri puts your existing web frontend in a native window using the operating
system's own browser engine, instead of shipping a copy of Chrome.

| | Tauri 2 | Electron |
|---|---|---|
| Download size | 2.5 to 10 MB | 80 to 150 MB |
| Memory at idle | 30 to 40 MB | 100 to 200 MB |
| Startup | under 500ms | 1 to 2 seconds |

You do not need to learn Rust to use Tauri. The built-in plugins cover file
access, notifications, and the system tray. Reach for Electron only when a
library you need exists for Node and nowhere else.

### Mobile: Capacitor 7

Capacitor wraps a static build of your web app in iOS and Android shells. One
codebase, three places to ship. It needs a static adapter:

```javascript
// svelte.config.js
import adapter from '@sveltejs/adapter-static';

export default {
  kit: {
    adapter: adapter({
      pages: 'build',
      assets: 'build',
      fallback: 'index.html',   // so client-side routing works
      precompress: false,
      strict: true,
    }),
  },
};
```

Getting to the App Store from there:

1. Build with the static adapter.
2. `npx cap add ios`
3. `npx cap copy ios`
4. Open the generated project in Xcode, set up signing with an Apple Developer
   account, which costs $99 a year.
5. Archive and upload.

Android is the same with `npx cap add android` and Android Studio, and a
one-time $25 fee.

If the app needs to feel genuinely native, with real native navigation and
gestures, use React Native with Expo instead. Capacitor's honest ceiling is
"a good web app in an app icon".

### Command line tools

| Situation | Tool |
|---|---|
| Fastest to write | Python + Typer + Rich |
| Full-screen terminal UI | Python + Textual |
| Hand someone a single file | Go + Cobra |
| Startup time or throughput matters | Rust + Clap |

Using Python here does not contradict "one language". That principle is about
your application code. A standalone script is a different program with
different constraints.

---

## What it costs

Path B, one server, running five apps plus your own git server and monitoring:

| Item | Monthly |
|---|---|
| Virtual private server, mid-size | $20 to $40 |
| Domain name | ~$1 |
| DNS and CDN (Cloudflare free tier) | $0 |
| Email, at low volume | $0 to $15 |
| **Total** | **about $21 to $56** |

The same five apps on a managed platform, each with a managed database, run
$150 to $400 a month. That gap is the entire argument for Path B. The cost you
pay instead is the evening you spend learning Docker Compose, and being the
person who fixes the server.

Roughly what that server holds:

| Running | Memory |
|---|---|
| Operating system and Docker | 2 to 3 GB |
| PostgreSQL, one per app, 3 to 5 apps | 4 to 8 GB |
| The applications themselves | 1 to 3 GB |
| Caddy | 80 MB |
| Git server and CI runner | 0.3 to 1 GB |
| Monitoring | 1.5 to 2.5 GB |
| A local LLM with one model loaded | 8 to 10 GB |
| Headroom | 2 to 4 GB |

Drop the local model and 16 GB is plenty.

---

## What was considered and passed over

Not "bad tools". Tools that lost a specific comparison for this specific
situation. Your situation may reverse any of these.

| Tool | Layer | Why it lost here |
|---|---|---|
| React / Next.js | Frontend | More code per feature. Genuinely better supported by AI models, which is a real point against this choice |
| Prisma | ORM | No native pgvector support, so vector work falls back to raw SQL |
| Express | API | Weak TypeScript story compared to Hono |
| Firebase | Everything | Cannot be self-hosted, and the data model is hard to leave |
| Supabase | Database and more | A very good product that bundles nine services. If you want the bundle, take it. It is the strongest alternative on this page |
| MongoDB | Database | Most application data is relational. PostgreSQL also does documents and vectors |
| Electron | Desktop | Large downloads, heavy memory |
| Strapi | CMS | Wants to own your schema. Directus reads a schema you already have |
| GitLab self-hosted | Git | 4 to 8 GB of RAM for one developer |
| Jira | Project tracking | Heavier than the work it tracks, at this size |
| Cypress | Browser testing | Slower than Playwright, weaker cross-browser |
| Jest | Unit testing | Vitest is faster on any Vite-based project |
| ELK stack | Logs | 4 to 8 GB against Loki's 1 GB for the same answer |
| Datadog / New Relic | Monitoring | Priced for companies with a monitoring budget |
| Google Analytics | Analytics | Sends your visitors to Google. Umami keeps them in your database |
| Pinecone / Weaviate | Vector database | A second database to run, for scale you do not have |
| Auth0 | Auth | $23 to $130 a month for what Better Auth does free |
| Kubernetes | Orchestration | The correct tool for a team of twenty. For one developer with five apps it is a second full-time job |

---

## The new tool filter

Someone will show you something shiny roughly every two weeks. Five questions:

1. **What layer is it?** If you cannot point at where it fits, it is either
   solving a problem you do not have or duplicating something you already run.
2. **Does it replace something you already chose?** Then the decision was made.
   Reopen it only for real news: the current tool was deprecated, its ownership
   changed, or you hit a wall it genuinely cannot clear.
3. **Have you actually hit the problem it solves?** If not, write it in a
   `docs/maybe-later.md` and get back to work.
4. **What does it cost to leave?** Ask before you adopt, never after. Anything
   that holds your data and has no export is a much bigger commitment than it
   looks on the landing page.
5. **What does it cost to run?** Memory, money, and your attention. If adding it
   means something else has to go, say which.

When you do adopt something, write down why in `docs/adr/`, one short file per
decision: what you chose, what you rejected, and what would make you change
your mind. Future you will not remember, and neither will your assistant.

---

## Version floors

| Tool | Minimum |
|---|---|
| Bun | 1.1+ |
| Node.js | 22+ |
| Python | 3.12+ |
| PostgreSQL | 16+ |
| TypeScript | 5.5+ |
| Biome | 2.0+ |
| SvelteKit | 2.0+ |
| Svelte | 5.0+ |
| Caddy | 2.8+ |
| Docker | 26+ |
| Docker Compose | 2.27+ |

---

## Environment variable template

```bash
# .env.example -- commit this file. Never commit .env itself.

# --- Project ------------------------------------------------------
PROJECT_SLUG=myapp
NODE_ENV=development

# --- Database -----------------------------------------------------
DATABASE_URL="postgresql://myapp:CHANGE_ME@myapp-db:5432/myapp"

# --- Cache and queue ----------------------------------------------
REDIS_URL="redis://valkey:6379"

# --- LLM ----------------------------------------------------------
OPENROUTER_API_KEY=""
ANTHROPIC_API_KEY=""
OPENAI_API_KEY=""
OLLAMA_BASE_URL="http://ollama:11434"

# --- App auth -----------------------------------------------------
BETTER_AUTH_SECRET=""
BETTER_AUTH_URL="http://localhost:5173"
GOOGLE_CLIENT_ID=""
GOOGLE_CLIENT_SECRET=""

# --- Email --------------------------------------------------------
EMAIL_API_KEY=""
EMAIL_DOMAIN="mail.example.com"
EMAIL_FROM="hello@example.com"

# --- Payments -----------------------------------------------------
STRIPE_SECRET_KEY=""
STRIPE_WEBHOOK_SECRET=""

# --- Deployment ---------------------------------------------------
DEPLOY_HOST="server.example.com"
DEPLOY_USER="deploy"
CLOUDFLARE_API_TOKEN=""
```

---

## Closing

The point of this document is not that these are the right tools. The point is
that having a written default frees your attention for the actual product.

Copy it. Change every row you disagree with. Keep the shape: a default per
layer, a reason next to it, and a swap you would accept. Then stop deciding and
start building.

*A boring stack lets you spend your thinking on the thing you are building.*
