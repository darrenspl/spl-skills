# Job: learning pack

Everything one lesson needs, in one folder beside the video: transcript, subtitles, screenshots,
chapters, notes, and a guide that fits the user's own repo. For a course, one pack per lesson.

This job makes files only. It plans the work in the repo and never does it. Building starts when the
user asks for that by itself.

## 1. Before you start

- Find the repo the ideas are for: the one the user named, else the current one, else none. Read its
  `AGENTS.md`, `README.md`, and latest handoff first.
- Every pack needs a folder with one video in it, because the file names are fixed. When several videos sit in one
  folder, give each its own folder there, with a hard link: the same file under a second name, using no more space.
  Then run each lesson folder by itself, not the folder above:

  ```bash
  cd "COURSE_FOLDER" && bash -c 'for v in *.{mp4,MP4,mkv,mov,MOV,webm,m4v,avi}; do [ -f "$v" ] || continue; mkdir -p "${v%.*}" && ln -n "$v" "${v%.*}/"; done'
  ```

- Never move, rename, or change the original video.
- Take the small sample in "Look at the screen" in SKILL.md for each lesson, with `--out` in a work folder of your
  own, not in the lesson folder. Tell the user the visuals line, and use it to pick the options below.

## 2. Extract

A link: first download it (see "Download" in SKILL.md). Then:

```bash
uv run "{skill_path}/scripts/extract_video.py" all "VIDEO_OR_FOLDER"
```

It works through a folder one video at a time, and writes down the speech on this computer, for free.
A second run skips what is done and goes on where it stopped.

| Need | Add |
|---|---|
| better words, slower | `--model medium` |
| a graphics card (check it works first; one job at a time) | `--device cuda --compute-type float16` |
| names and rare words | `--initial-prompt "Name, Tool, Term"` |
| the language, only when known | `--language en` |
| visuals high: slides, code, a screen recording | `--scene-threshold 0.12 --max-gap 15` |
| visuals low: a talking head | `--scene-threshold 0.3` |
| new options over an old run | `--force` (the old output moves to `.previous/`) |

`screenshots`, `transcript`, or `storyboard` in place of `all` does only that part.

## 3. Write

Read all of `transcript.md`, to the last line. Look at `screenshots/contact-sheet.jpg` and
`storyboard.md`, and open single pictures where a diagram, screen, or command matters. If
`notes.md`, `implementation-guide.md`, or `chapters.txt` is already there, move the old one to
`.previous/<UTC time>/learning/` first.

1. **`notes.md`** and **`implementation-guide.md`**: follow steps 2 to 5 of `notes.md` in this folder of
   references. The work folder is the lesson folder. The words and the sample are done, so of step 1 there only
   `on-screen.md` is left: write it from `screenshots/`. No `stills/` folder here. Notes also cover what was shown on screen, warnings,
   and what to verify. Mark `[UNCLEAR]` (hard to hear), `[INFERENCE]` (your own step), and
   `[UNVERIFIED]` (may be out of date).
2. **`chapters.txt`**: one `HH:MM:SS Title` a line. The first is `00:00:00`. Put them at real changes of
   topic, 5 to 12 an hour, with titles of 3 to 7 words.

With a repo, the guide's phases become work packets. Put this at the top of the guide:

```markdown
## Fit with <repo>
### Apply now
### Defer
### Not applicable
## What the repo has today
```

and give each step these lines on top of What, Why, How, Checkpoint:

- Source: [HH:MM:SS]
- Repo today: what you saw, with the file
- Depends on, and must not change
- Undo

End the guide with the decisions only the user can make, the risks, and one prompt a new Claude Code or
Codex chat can run for the first packet. An idea with no proof that it fits goes under Defer. A short
intro lesson may give only a small plan, and that is fine.

## 4. Check

```bash
python3 "{skill_path}/scripts/check_notes.py" "LESSON_FOLDER"
python3 "{skill_path}/scripts/validate_learning_pack.py" "LESSON_FOLDER" --write "REPO_PATH_OR_none"
```

The second one checks that the video is unchanged, every part is there, and the chapters are in order,
then writes `learning-manifest.json`. Run it last, and again after any change to the transcript. Both must exit 0.
Then read your notes once more: they must cover the end of the video, not only its start.

## What is in the folder

`transcript.json` (every word with its time), `.md`, `.txt`, `.srt`, `.vtt`; `storyboard.md`;
`screenshots/` with `index.md` and `contact-sheet.jpg`; `manifest.json`; `notes.md`;
`implementation-guide.md`; `chapters.txt`; `learning-manifest.json`. `.work/` is an unfinished run and
`.previous/` holds older versions: delete neither unless the user asks.