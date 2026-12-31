# Default Stack - Embedded Reference

The stack `/spl-git-init` scaffolds with when you do not tell it otherwise.

This file is the only stack source the skill uses. It is bundled here on
purpose: the skill depends on nothing outside its own folder, so it behaves
identically on a brand new laptop and on a machine that has been in use for
years.

**These are defaults, not requirements.** They are a set of choices that work
well together, put here so a new project is not blocked on a week of
deliberation. Your employer's standard, your team's existing skills, and your
client's constraints all outrank this table. Swap any row you have a reason to
swap, and write the reason in `docs/tech-stack.md`.

**This file is a reference, not the source of truth.** Do not edit it to record
a project's choices. Per-project stack decisions belong in that project's
`docs/tech-stack.md`, in its Deviations table, with a matching ADR.

| Field | Value |
|---|---|
| Dated | April 2026 |

---

## The default stack

| Layer | Technology | Why this one |
|---|---|---|
| Language | TypeScript (strict) | Type safety catches AI hallucinations at compile time |
| Runtime | Bun 1.1+ | Roughly 20x faster scripts, one toolchain |
| Frontend | SvelteKit 5 (runes) | 35% faster rendering, 60 to 80% smaller bundles than React |
| Styling | Tailwind CSS + shadcn-svelte | AI generates utility classes reliably; components live in the repo |
| Backend | SvelteKit API routes | Default. Hono only when extracting a multi-client API |
| Database | PostgreSQL 16 + pgvector | Relational and vector in one engine, one backup, one thing to monitor |
| ORM | Drizzle | Native pgvector, zero codegen, 7.4 KB, SQL-like syntax |
| DB admin | pgAdmin (prod), Drizzle Studio (dev) | Closes the gap that Supabase Studio fills elsewhere |
| App auth | Better Auth | TypeScript first, native SvelteKit and Drizzle. Successor to Lucia |
| Infra SSO | Authentik | OAuth2 / OIDC / SAML across self-hosted tools |
| AI / LLM | OpenRouter primary, Ollama local | Multi-model routing, no vendor lock |
| Cache / queue | Valkey + BullMQ | Redis compatible, Linux Foundation governance |
| Reverse proxy | Caddy v2 | Automatic HTTPS, simple config, zero downtime reload |
| Git host | Your choice | GitHub, GitLab, Codeberg, or self-hosted Forgejo/Gitea. The CI file works on all of them |
| CI/CD | GitHub Actions syntax | Workflows in `.github/workflows` run on GitHub, Forgejo, and Gitea unchanged |
| Deployment | SSH + Docker Compose | Push to main, the runner does the rest |
| Observability | Grafana, Loki, Prometheus, Uptime Kuma, GlitchTip | Roughly 2 GB, against 4 to 8 GB for ELK |
| Analytics | Umami | Cookie free, data stays in your own Postgres |
| Desktop | Tauri 2 | 90% smaller bundle than Electron |
| Mobile | Capacitor 7 wrapping SvelteKit static | One codebase, three targets |
| Static sites | Astro to Cloudflare Pages | Fastest SSG, free CDN |
| CLI / TUI | Python + Typer + Rich, or Textual | Best velocity for tools. Does not violate TypeScript-everywhere, which covers web and server |
| Lint / format | Biome 2.x (TS), Ruff 0.8+ (Python) | 120 char lines, double quotes, semicolons |
| Testing | Vitest, Playwright, pytest | 80% unit coverage target, critical paths covered end to end |

## Minimum versions

Bun 1.1, Node 22, Python 3.12, PostgreSQL 16, TypeScript 5.5, Biome 2.0,
SvelteKit 2.0, Svelte 5.0, Caddy 2.8, Docker 26, Docker Compose 2.27.

## Non-negotiable principles

1. Self-hosted first. Minimize external SaaS and recurring cost.
2. Open source mandatory. Nothing that can be rug-pulled.
3. TypeScript everywhere in web and server code.
4. Data sovereignty. User data stays on infrastructure we control.
5. No vendor lock-in. Data exportable, standards-based APIs.
6. AI-first from day one. `CLAUDE.md` in every project root.
7. Monolith first, with documented extraction paths.
8. Loosely coupled services that can be swapped independently.
9. Built as if it will be multi-tenant, from the first commit.
10. Documentation is the persistent memory layer across sessions.

## Decision tree by project type

```
Project type?
├── Static content -> Astro + Tailwind -> Cloudflare Pages
├── Dynamic web app
│   ├── Solo or prototype -> SvelteKit + Postgres + Better Auth + Compose
│   ├── Standard SaaS     -> SvelteKit + Postgres + Drizzle + Better Auth
│   └── Multi-client      -> SvelteKit frontend + Hono API + Postgres
├── API / backend
│   ├── ML in the loop    -> FastAPI + SQLAlchemy 2.0+
│   ├── TypeScript        -> SvelteKit API routes, or Hono
│   └── Max performance   -> Go stdlib (rare)
├── Mobile
│   ├── Reuse web code    -> Capacitor 7 + SvelteKit static (default)
│   ├── Native feel       -> React Native + Expo
│   └── Performance       -> Flutter
├── Desktop
│   ├── Lightweight       -> Tauri 2 (default)
│   └── Forced ecosystem  -> Electron
└── CLI tool
    ├── Fast to write     -> Python Typer + Rich (default)
    ├── Rich TUI          -> Python Textual
    ├── Single binary     -> Go Cobra + Bubble Tea
    └── Performance       -> Rust Clap
```

## TypeScript configuration, mandatory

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

Strict mode catches 60 to 80% of AI hallucinations at compile time. It is not
optional and it is not a style preference.

## Deployment hard rules

1. `.env` files never enter git. No exceptions.
2. Every container has an explicit `container_name`. Service names are scoped
   to their Compose project and do not resolve across stacks on a shared
   external network. Skip it and DNS breaks silently at 3 AM.
3. Databases never join the proxy network and never expose a host port.
4. Migrations run BEFORE the new image goes live.
5. Image tags are pinned. `latest` is for prototypes only.
6. Secrets generated per service. No shared passwords.
7. Backups are `pg_dump`, never the git host's built-in backup.
8. Reload Caddy, never restart it.
9. The CI runner gets a dedicated SSH key, never a personal one.
10. A deploy that fails mid-migration stops and waits for a human.

## Rejected, with the reason

| Tool | Why not |
|---|---|
| React / Next.js | More boilerplate, larger bundles |
| Prisma | No native pgvector support, heavy query engine |
| Express | Old, slow, weak TypeScript support |
| Lucia Auth | Deprecated March 2025 |
| Supabase | Bundles nine or more services, conflicts with monolith first |
| MongoDB | Postgres covers relational and vector in one engine |
| Coolify | 15 containers, opaque database state, GUI-only config |
| Traefik | Label sprawl, Docker socket exposure |
| Electron | Bloated bundles, high memory |
| Strapi | Wants to own your schema; Directus is database first |
| Gitea | For-profit governance risk |
| Cypress | Slower than Playwright, weaker cross-browser |
| Jest | Vitest is faster on Vite projects |
| ELK | Too heavy; Grafana plus Loki is a fraction of the RAM |
| Google Analytics | Data leaves the building |
| Pinecone, Weaviate, Qdrant | Unnecessary below roughly 50M vectors |
| Auth0 | Paid per tenant; Better Auth and Authentik are free |

## The new tool filter

1. What layer is it? If it does not fit the architecture, it solves a problem
   you do not have.
2. Does it replace something already chosen? Then the decision is made. Do not
   relitigate without new evidence: a deprecation, a governance shift, or a
   real capability gap.
3. Have you actually hit the problem? If not, it is premature.
4. Is it self-hostable and open source? If not, it fails principles 1 and 2.
5. What does it cost in RAM and operational attention?

Passing all five earns an ADR, and the ADR earns the row in the table.

---

*Boring stacks let you spend your brain on the product.*
