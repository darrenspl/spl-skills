---
name: spl-email-forge
description: >-
  Turn rough content into an email-native HTML message (inlined CSS, table-hybrid
  layout, Outlook MSO conditionals, plain-text alternative), validate it against a
  hard checklist, then send it through the Mailgun HTTP API after the user says yes to
  the recipient and subject, or create a faithful Gmail draft via raw MIME.
  Sends to no address the user did not name. Never uses
  browser copy-paste or the Gmail MCP create_draft tool (both destroy formatting).
  Use when the user says "forge an email", "forge this into an email", "send this
  as an email", "email this to", "make a Gmail draft of this", or
  wants any styled or HTML email composed, tested, delivered, or drafted.
---

## Before any message: check that it is true

When the message says a thing is done, fixed, live, sent, or changed, check it where the
reader will look (the live page, the published app, the file in their folder) before you
draft. Then:

1. Write the check in your reply: what you ran and what it showed.
2. A claim you cannot check comes out, or the message says plainly what is still pending.
3. Do not publish, deploy, or change anything to make a claim true unless the user asks.

The reader must never be the one who finds out it is not true.

# spl-email-forge

Ship HTML email that looks in the inbox exactly as designed. One pipeline, two
transports: Mailgun HTTP API (default) or a faithful Gmail draft via raw MIME
(the user presses Send in Gmail).

## Rule 0: the user picks who gets it

If the user names a recipient, that is the recipient. Do not add a CC, a BCC, a
test copy, or any other address they did not name. Naming a recipient is not yet a
yes to send: show the recipient and subject, and wait for a yes before each send.

## Never offer what the user did not offer

**Write only the commitments the user put in the invoking message. Invent no
others.** An email is a business document. Every offer inside it is a promise the
user has to honour, made in their name, to someone who will hold them to it.

Specifically forbidden unless the user said it in this conversation:

- Offering to do work on the recipient's behalf ("we can do the install for you",
  "happy to run it in your tenant", "we can take that off your plate")
- Offering access, permissions, scope, a meeting, a call, a discount, a timeline,
  or a next step the user did not name
- Offering a document, option, or fallback found in the repo. **A file existing is
  not authorisation to offer it.** It may describe a path the user already refused.
- Softening a boundary the user set. If they declined to do something, the email
  does not reopen it.

The pattern to copy: state what is delivered, state what the recipient does next,
stop. Where an offer feels natural, leave it out and mention to the user that you
left it out. They can add it in one line; they cannot unsend it.

## Hard rules (never break these)

1. NEVER paste-route HTML. Do not tell the user to copy-paste rendered HTML into
   a compose window. Clipboard and contenteditable sanitizers strip styles.
2. NEVER use the Gmail MCP `create_draft` tool for formatted email. It has
   stripped images (anthropics/claude-ai-mcp #389) and rewritten URLs
   (anthropics/claude-code #66847). Draft mode uses raw MIME via the Gmail REST
   API instead (`scripts/gmail_draft.py`).
3. NEVER send to a recipient the user did not name. If no recipient was given, or
   it is unclear who gets it, ask.
4. NEVER send without a yes. Before each send, show every recipient and the subject
   and wait for the user's yes. One yes covers one send. If the recipient, subject,
   or content changes after the yes, ask again.
5. The test copy is OFF unless the user asks for it. An unrequested copy to a second
   address breaks Rule 0.
6. NEVER hardcode or echo secrets. Keys come from environment variables or a
   one-time paste (see Secrets).
7. Validation must PASS before any send or draft. The scripts run it again and stop on a FAIL.

## Inputs

| Input     | Required  | Notes                                            |
|-----------|-----------|--------------------------------------------------|
| content   | Yes       | Markdown or rough text from the user             |
| recipient | Yes       | Email address the user named; ask if missing     |
| subject   | Yes       | Ask if missing; propose one from the content     |
| tone      | No        | formal, warm, terse; default professional        |
| mode      | No        | `send` (Mailgun, default) or `draft` (Gmail MIME)|

## Pipeline

Work in a scratch directory. Produce exactly two content files: `email.html`
and `email.txt`. The commands below read them from the current directory. If this
skill is not in `~/.claude/skills/`, use the folder it is in.

1. **Parse inputs.** Default `mode=send`. If a required input is missing, ask for it
   in one question. Never guess a recipient.
2. **Generate `email.html`.** Start from `references/skeleton.html`. Fill
   `{{subject}}`, `{{preheader}}`, `{{content}}`. Write the body as email-safe
   HTML: every style inline, tables for structure, 600px single column, no
   flex/grid, no external CSS, no scripts, absolute https image URLs with alt
   and width/height. For any CTA, use `references/button.html`. Full rendering
   rules: `references/email-rules.md`.
3. **Generate `email.txt`.** Readable plain-text version. Links spelled out.
4. **Validate.** Run
   `python3 ~/.claude/skills/spl-email-forge/scripts/validate.py email.html email.txt`.
   On FAIL: fix and re-run until PASS. Show the user the PASS line and size.
5. **Branch by mode.**

### Branch A: send (Mailgun, default)

1. Check the config (see Secrets). The script stops and names any variable that is missing.
2. **Preview.** Run it without `--yes`. It prints From, To, Cc, and Subject, and sends nothing:
   `python3 ~/.claude/skills/spl-email-forge/scripts/send_mailgun.py --to <recipient> --subject "<subject>" < /dev/null`
   Exit code 3 here means "waiting for a yes". It is not an error.
3. **Ask.** Show the user every recipient and the subject: "Send to {recipient} with
   subject {subject}? (yes/no)". Wait for the answer.
4. **Send.** Only after that yes, run the same command with `--yes` added.
   Report the returned Mailgun message id and queued status.
5. **User asked for a test copy?** Send it to `MAILGUN_REPLY_TO` first, with its own
   yes, and tell them to check desktop and phone. The real send needs a new yes.

### Branch B: draft (Gmail, raw MIME)

1. Resolve `GMAIL_OAUTH_TOKEN` (scope `gmail.compose` or `gmail.modify`;
   tokens expire roughly hourly).
2. `python3 ~/.claude/skills/spl-email-forge/scripts/gmail_draft.py --to <recipient> --subject "<subject>"`
3. Report the draft id and tell the user: open Gmail drafts, review, press
   Send. Both text and html parts are included by design.

## Secrets and environment

Read config from the environment first:

```
MAILGUN_API_KEY    required for send
MAILGUN_DOMAIN     required for send: the domain verified in Mailgun, like mail.example.com
MAILGUN_FROM       required for send: the sender, like "My App <hello@mail.example.com>"
MAILGUN_API_BASE   required for send: https://api.mailgun.net (US) or
                   https://api.eu.mailgun.net (EU)
MAILGUN_REPLY_TO   optional: sets h:Reply-To. Used as a send target ONLY when the
                   user asks for a test copy.
GMAIL_OAUTH_TOKEN  required for draft mode only
```

**In Claude Code / local machines:** these live in the shell environment.
Bun twins of the senders exist in `scripts/` (`send-mailgun.ts`,
`gmail-draft.ts`) if a TypeScript path is preferred. They take the recipient and
subject as plain arguments, and the sender also waits for `--yes`.

**In Claude chat (claude.ai sandbox):** Python 3 and Node are available; Bun is
not, so use the Python scripts. There is no persistent secret store. If
`MAILGUN_API_KEY` is unset, offer the user two options, once:
  a. Paste the key for this conversation. Export it into the bash session
     (`export MAILGUN_API_KEY=...`). Warn plainly, one line: the key will
     appear in this chat transcript; rotate it in Mailgun if that matters.
  b. Hand-off mode: skip sending here. Output `email.html`, `email.txt`, and
     the exact command for the user to run on their own machine. In a terminal the
     script shows the recipient and subject and asks for a yes itself:
     `python3 ~/.claude/skills/spl-email-forge/scripts/send_mailgun.py --to ... --subject "..."`
Never store keys in files, memory, or skill sources.

## Failure handling

- Validator FAIL: fix the HTML, never bypass.
- HTTP 401 from Mailgun: bad key or wrong region. Tell the user to check
  that `MAILGUN_API_BASE` matches the region of their Mailgun domain.
- HTTP 400 with "not allowed": domain not verified; point the user at the
  Mailgun dashboard DNS checks (SPF, DKIM, DMARC on `MAILGUN_DOMAIN`).
- Gmail 401: token expired; ask for a fresh one.

## Files in this skill

- `references/skeleton.html` : the email-safe page skeleton (fill and go)
- `references/button.html` : table-cell CTA button that also works in Outlook desktop
- `references/email-rules.md` : condensed 2026 rendering rules and rationale
- `scripts/validate.py` : the hard gate; exit 0 PASS, 1 FAIL
- `scripts/send_mailgun.py` : sender (stdlib only); waits for a yes, `--dry-run` supported
- `scripts/gmail_draft.py` : raw-MIME draft creator (stdlib only)
- `scripts/send-mailgun.ts`, `scripts/gmail-draft.ts` : Bun twins for local use
- `scripts/test_email_forge.py` : self-check; sends nothing
