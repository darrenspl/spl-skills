# AFK-PLAN

Ordered task list. One task per iteration. Each task must be one sentence and
verifiable by one command.

Markers: `[ ]` open, `[x]` done, `[!]` blocked.
Priority: P1 highest, P5 first to be cut.

## Phase 1: Foundation
- [ ] P1 T001 Add users table to the Drizzle schema | verify: bun run check
- [ ] P1 T002 Generate and apply the migration | verify: bun run db:push

## Phase 2: Server
- [ ] P1 T003 Add session handling to hooks.server.ts | verify: bun run test
- [ ] P2 T004 Add RLS policy with SET LOCAL on every tenant table | verify: bun run test

## Phase 3: UI
- [ ] P2 T005 Build the login route | verify: bun run build
- [ ] P3 T006 Build the dashboard shell | verify: bun run build

## Phase 4: Polish
- [ ] P4 T007 Empty states for every list view | verify: bun run check
- [ ] P5 T008 Loading skeletons | verify: bun run check
