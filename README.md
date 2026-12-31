# spl-skills

Skills for Claude Code. Free to use, change, and share.

A skill is a folder of instructions that Claude Code reads when it needs them. You install one by
putting its folder in `~/.claude/skills/`.

## The skills

| Skill | What it does |
|---|---|
| [spl-grillme](spl-grillme/) | Asks you hard questions about a plan until every choice is settled, then writes the answers to a file |
| [spl-git-init](spl-git-init/) | Starts a new project: README, docs, a check that blocks secrets, and the first commit |
| [spl-tech-stack](spl-tech-stack/) | Suggests what to build with, gives a reason for each pick, and writes it into your repo |
| [spl-go](spl-go/) | Works through your repo's to-do list: gives each task to a worker, checks it, merges it, and starts the next |
| [spl-ultra](spl-ultra/) | Puts a whole team of agents on one hard task |
| [spl-recommended](spl-recommended/) | Tells Claude "yes, build all of it", so it stops asking |
| [spl-prompt-perfect-executor](spl-prompt-perfect-executor/) | Turns a rough request into a clear one, then does it and checks the result |
| [spl-git-sync](spl-git-sync/) | Saves, merges, and pushes every repo in a folder, then proves each copy matches |
| [spl-email-forge](spl-email-forge/) | Writes an HTML email that looks right in Gmail and Outlook, then sends it after your yes. Needs Mailgun or Gmail |
| [spl-hand-off](spl-hand-off/) | Writes a note and a first message, so your next chat can pick up the work |
| [spl-aichats](spl-aichats/) | Keeps a written record of each AI chat next to your code |
| [spl-aichats-repair](spl-aichats-repair/) | Finds old Claude Code chats with no record and writes the missing ones. Needs Node |
| [spl-wrapup](spl-wrapup/) | Ends a work session: logs the chat, commits, and leaves notes for next time. Needs `spl-aichats` |
| [spl-youtube-value](spl-youtube-value/) | Turns a video into notes, a guide, a transcript, and stills, or answers a question about it. Needs `yt-dlp`, `ffmpeg`, and `uv` |
| [spl-afk](spl-afk/) | Runs a long build while you are away, with a spending cap, tests, and a way back |

New here? Start with `spl-grillme`. It changes no code.

## Install

Copy all of them (Mac, Linux, or WSL):

```bash
git clone https://github.com/darrenspl/spl-skills.git
mkdir -p ~/.claude/skills
cp -r spl-skills/spl-* ~/.claude/skills/
```

This writes over a skill of the same name. For one skill, copy only its folder.

Then start a new Claude Code session and type the name with a slash, such as `/spl-grillme`.

## Before you run them

- Read a skill's `SKILL.md` first. It is plain text, and it is what Claude will follow.
- `spl-git-init` and `spl-wrapup` make commits. `spl-wrapup` can also push them.
- `spl-git-sync` commits everything in every repo below the folder you are in, then pushes. Run it with
  `--dry-run` first. It pushes to GitHub only after you allow it in its settings.
- `spl-aichats-repair` writes chat records into your repos, and can commit and push them. Run its preview first.
- `spl-go` commits, merges, and pushes to the branch you are on. If a push releases your app, use another branch.
- `spl-afk`, `spl-go`, and `spl-ultra` can spend many tokens. Set limits first where the skill has them.
- `spl-email-forge` can send real email. It shows you who gets it and waits for your yes.
- `spl-youtube-value` downloads from the web. Only use it on videos you are allowed to download.

## Credit and license

`spl-grillme` is built on `grill-me` by [Matt Pocock](https://github.com/mattpocock/skills), used under
the MIT license. That license is in `spl-grillme/LICENSE-grill-me`.

`spl-youtube-value` uses some settings from [claude-video](https://github.com/bradautomates/claude-video) by
Bradley Bonanno, under the MIT license. That license is in `spl-youtube-value/LICENSE-claude-video`.

All else is under the MIT license. See [LICENSE](LICENSE).
