# spl-email-forge

Turns rough text into an HTML email that still looks right in Gmail and Outlook. Then it sends the email
with Mailgun, or saves it as a Gmail draft.

**It asks first.** It shows you the recipient and the subject, and waits for your yes before each send.

| You say | You get |
|---|---|
| "Send this as an email to a@example.com" | A checked email, a question, then the send |
| "Make a Gmail draft of this" | A draft in Gmail. You press Send |

Start it with `/spl-email-forge` in Claude Code, or just ask for an email.

## Good to know

- It sends only to addresses you name. It adds no copies.
- It does not add offers or promises you did not make.
- A script checks each email first: size, layout, images, alt text, and text that is hard to read.
- Every email also has a plain text version.
- Your key is read from your shell. It is never saved in a file.
- It needs Python 3.8 or newer. The two `.ts` scripts are optional and need Bun.

## Set it up

To send, you need a Mailgun account with a verified domain. Set these in your shell:

| Variable | What it is |
|---|---|
| `MAILGUN_API_KEY` | Your Mailgun key |
| `MAILGUN_DOMAIN` | Your verified domain, like `mail.example.com` |
| `MAILGUN_FROM` | The sender, like `My App <hello@mail.example.com>` |
| `MAILGUN_API_BASE` | `https://api.mailgun.net` for the US, `https://api.eu.mailgun.net` for the EU |
| `MAILGUN_REPLY_TO` | Optional. Where replies go |

If a needed one is missing, the script stops and names it.

For Gmail drafts, set only `GMAIL_OAUTH_TOKEN`, with the `gmail.compose` scope. It runs out after about an hour.

## Test it

This sends nothing:

```bash
python3 ~/.claude/skills/spl-email-forge/scripts/test_email_forge.py
```
