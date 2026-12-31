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
| [spl-aichats](spl-aichats/) | Keeps a written record of each AI chat next to your code |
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
- `spl-afk` runs without you and spends tokens. Set its limits first.
- `spl-youtube-value` downloads from the web. Only use it on videos you are allowed to download.

## Credit and license

`spl-grillme` is built on `grill-me` by [Matt Pocock](https://github.com/mattpocock/skills), used under
the MIT license. That license is in `spl-grillme/LICENSE-grill-me`.

`spl-youtube-value` uses some settings from [claude-video](https://github.com/bradautomates/claude-video) by
Bradley Bonanno, under the MIT license. That license is in `spl-youtube-value/LICENSE-claude-video`.

All else is under the MIT license. See [LICENSE](LICENSE).
