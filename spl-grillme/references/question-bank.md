# Question bank

A starting hand for Phase 1, not a script. Pull the sections that fit the
topic, delete what does not apply, add what the bank missed. The value is not
that these are clever questions. It is that two grillings of the same topic,
months apart, cover the same ground.

Every question below is asked **with your recommended answer attached**. A bare
question makes the user do your work.

Questions marked **[R]** are the ones that most often need Phase 2b research
rather than an answer from the user. Before dispatching, name the decision.

---

## Scope: what is not being built

The cheapest questions in the bank. Ask them first.

- What is the smallest version that is still worth shipping?
- What is explicitly out of scope for v1? Name three things.
- Who is the first user, and are they in the room?
- What happens if this is never built? If the answer is "not much", stop here.
- Is there an existing thing that already does 80 percent of this? **[R]**
- What does done look like, stated as something you can observe?

## Data and schema

- What is the entity here, and what is merely an attribute of one?
- What is the natural key, and is it stable? Names and emails are not.
- Which fields are optional today because you have not decided, versus
  optional forever?
- What is the read pattern? The write pattern? Which one is hot?
- Does anything need history, or does last-write-wins cover it?
- What is the delete story: hard, soft, or never?
- Does the database enforce this, or does application code? Prefer the database.
- Time zones and clocks: stored as UTC, displayed how? **[R]**

## State and flow

- Draw the state machine. Which transitions are illegal, and what stops them?
- What happens on a partial failure halfway through?
- Is this idempotent? What happens on a double submit or a retry?
- Where does the work happen: request path, background job, or scheduled?
- What is the queue, and what happens when it backs up?

## Interfaces and contracts

- Who else consumes this? Name them, then decide if this is a breaking change.
- What is the version story for the contract?
- What does an error look like to the caller? A shape, not a string.
- What is guaranteed, and what is merely true today?

## Auth and trust boundaries

- Where exactly is the trust boundary? Draw it before answering the rest.
- Who can read this? Who can write it? Who can grant that?
- Is authorization checked in one place, or in every caller?
- What is validated at the boundary, and what is trusted after it?
- Where do the secrets live, and what does a leak require: one mistake or two?
- What is logged, and does any of it contain something private?

## Failure and operations

- What is the blast pattern when the third-party service is down: fail closed,
  fail open, or degrade?
- What are the timeouts and the retry policy? **[R]**
- How do you find out this broke: an alert, a user, or a quarterly report?
- What is the rollback, stated as a command?
- What is the backup, and when did you last restore from one?

## The empty and the extreme

- What does the empty state look like? It is the first thing every user sees.
- What does this look like with one row? With a million? **[R]**
- What is the longest string a user can put in the shortest field?
- What breaks on the second concurrent user?

## Cost and constraint

- What does this cost per month at the expected volume? **[R]**
- What is the limit that bites first: rate limit, quota, memory, or budget? **[R]**
- What is the deadline, and is it real or aspirational?
- Who maintains this in a year?

## Stack and dependency

- Does the repo's stack file already answer this? If so, this is a
  confirmation, not a decision.
- Can the standard library do it? Can a dependency already installed do it?
- If adding a dependency: who maintains it, when did it last ship, and what is
  the exit if it dies? **[R]**
- Is this a published standard with a steward, or one team's convention? **[R]**

## Teaching and handoff

Ask these when the artifact will be read by someone who was not in the room.

- What will the next reader assume that is wrong?
- Which decision here looks arbitrary and needs its reason written down?
- Is the house convention being taught as if it were the industry standard? If
  so, label both.

---

## The three red-team questions (Phase 4)

Not optional, and not part of the bank above. Ask all three, every time,
unless `--quick`.

1. **The load-bearing assumption.** Which single assumption, if false, costs the
   most rework? What would have to be true for it to hold?
2. **The expensive door.** Which decision here is cheap to change today and
   dear to change in six months? Is it being made too fast?
3. **The thing nobody asked about.** Rollback, the second user, the empty
   state, the migration, the outage. Pick the one that fits and press on it.
