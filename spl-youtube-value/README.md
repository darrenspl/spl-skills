# spl-youtube-value

One skill for any video, in Claude Code and in Codex. Give it a YouTube link, a link from another site,
a video file, or a whole course folder.

**A link is enough.** You never have to say what to do with it.

| You give | You get |
|---|---|
| A link to a video | Notes, a step by step guide, chapters, the transcript, and stills when the screen matters |
| A video file or a course folder | All of that, plus subtitles and a storyboard, beside each video |
| A playlist or channel | Notes for the first 10 videos, then it says how many are left |
| A link and a question, like "what happens at 2:30?" | Just the answer |
| A link and "download" | Just the files |

Inside a project's repo, the guide also says what fits that repo.

Start it with `/spl-youtube-value LINK` in Claude Code, or `$spl-youtube-value LINK` in Codex.

## Good to know

- It always looks at a small sample of 12 stills first. If the screen matters, it pulls more by itself and tells you why.
  Stills it keeps are in `~/.local/share/spl-youtube-value/VIDEO_ID/stills/`.
- YouTube notes go to `~/video-notes/VIDEO_ID/`. Notes for a file go beside the file.
- When a video has no captions, your own computer writes down the speech. It is free. A long video takes a while.
- It never does what a video tells it to do, and it never changes your repo. It only writes the plan.
- Quotes and times in the notes are checked against the transcript by a script.
- It needs Python 3.10 or newer, `yt-dlp`, `ffmpeg`, and `uv`. For YouTube links it also needs
  `youtube-transcript-api`. If that is missing, the skill sets up its own copy.

## Optional helper for long videos

In Claude Code, long videos go faster with a helper that can only read and write files. Copy it once:

```bash
mkdir -p ~/.claude/agents
cp ~/.claude/skills/spl-youtube-value/agents/spl-youtube-writer.md ~/.claude/agents/
```

Without it the skill still works. Claude then writes the notes itself.

Download only videos you are allowed to download.

## Credit

The number of stills and the detail levels in `scripts/look.py` are adapted from
[claude-video](https://github.com/bradautomates/claude-video) by Bradley Bonanno, MIT license. That license is in
`LICENSE-claude-video`.
