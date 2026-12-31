#!/usr/bin/env python3
"""Check every quote and time in finished notes against the transcript.

Usage: python3 check_notes.py WORK_DIR
(WORK_DIR holds transcript.md, notes.md and implementation-guide.md)

Exits 1 and names each quote that is not in the transcript, and each time that is
more than 60 seconds away from the quote it stands beside, or after the video ends.

How to write them, so they can be checked:
  "words said in the video" (46:37)   the time comes right after its quote
  "we use [Claude] every day"         [ ] marks a caption fix, 3 words at most,
                                      with 2 unmarked words in the quote for each marked one
  "the first part ... a later part"   ... marks words left out, 200 at most,
                                      with 3 words or more in each part
A LOOK line is for a person to judge: a caption fix, a time with no quote, or a quote where
"..." leaves out a word like "not", so it may say the opposite. LOOK lines do not fail the check.
Code is skipped.
"""
# ponytail: only double quotes are read. A quote in 'single' marks or a bare > block is
# not seen, since apostrophes and callouts look the same. The writer rules ask for double.

import html
import json
import re
import sys
from pathlib import Path

from fetch_transcript import format_timestamp
from save_notes import NAMES

TIME = r"(?:\d{1,2}:)?\d{1,3}:\d\d"
SPOKEN_LINE = re.compile(rf"(?:\[({TIME})\]|({TIME})$)(.*)")
NOTE_TIME = re.compile(rf"(?<![\d:.])({TIME})(?![\d:])(?!\s*[ap]\.?m\b)", re.I)
VERSE = re.compile(r"\b(?!(?:At|From|To|Around|About|Near|By|Until|See|And|Between)\b)[A-Z][a-z]+\.? $")
NEW_BLOCK = re.compile(r"\s*([-*+] |\d+[.)] |#|\|)")
# ponytail: English only. Add the words of another language when a video needs it.
NO = re.compile(r"(?:not?|never|nor|neither|none|nobody|nothing|nowhere|without|cannot|.+n't|"
                r"(?:ai|are|ca|could|did|does|do|had|has|have|is|might|must|need|sha|should|was|were|wo|would)nt)(?:'\w+)?")
FIX, CUT = object(), object()
NEAR = 10  # words. ponytail: a "not" further from an end of the quote than this is not seen


def seconds(time: str) -> int:
    total = 0
    for part in time.split(":"):
        total = total * 60 + int(part)
    return total


def split_words(text: str) -> list:
    text = re.sub("[’‘ʼ]", "'", html.unescape(text)).casefold()
    found = re.findall(r"(?:\d*(?:[.,]\d+)+[^\W_]*|[^\W_]+(?:'[^\W_]+)*)[+#%]*|[$€£¥₹]", text)
    return [w for w in found if w not in ("um", "uh")]


def read_transcript(text: str) -> tuple:
    """Every spoken word, and beside it the time of its line (None when there are no times)."""
    words, times, now = [], [], None
    lines = [line.strip() for line in text.splitlines()]
    timed = any(SPOKEN_LINE.match(line) for line in lines)
    for line in lines:
        match = SPOKEN_LINE.match(line)
        if match:
            now, line = seconds(match[1] or match[2]), match[3]
        elif timed and (now is None or line.startswith("## ")):
            continue  # title, link and channel at the top, and chapter names
        new = split_words(re.sub(r"\[[^\]]*\]", " ", line))  # [Music] is not speech
        words += new
        times += [now] * len(new)
    return words, times


def read_quote(quote: str) -> list | None:
    """A quote as words, FIX and CUT marks. None when more is marked than a small fix."""
    quote = re.sub(r"\[\s*(?:\.{3,}|…)\s*\]", "...", quote)
    parts, fixed = [], 0
    for inside, cut, plain in re.findall(r"\[([^\]]*)\]|(\.{3,}|…)|((?:[^\[.…]|\.(?!\.\.))+|.)", quote, re.S):
        if cut:
            parts.append(CUT)
        elif plain:
            parts += split_words(plain)
        else:
            size = max(1, len(split_words(inside)))
            if size > 3:
                return None
            fixed += size
            parts.append(FIX)
    plain_count = sum(isinstance(p, str) for p in parts)
    return None if fixed * 2 > plain_count else parts


def find(parts: list, words: list, keep_no: bool = False) -> set:
    """Every (start, end) in the transcript where the quote was said.

    With keep_no, only where "..." leaves out no word like "not"."""
    cut_before, cut_after = parts[0] is CUT, parts[-1] is CUT
    while parts[-1] is CUT:
        parts = parts[:-1]
    while not isinstance(parts[0], str):  # start at a word that was heard, so the time is right
        parts = parts[1:]
    sizes, size = [], 0  # plain words in each piece between cuts
    for part in [*parts, CUT]:
        if part is CUT:
            sizes.append(size)
            size = 0
        else:
            size += isinstance(part, str)
    # Short pieces far apart would fit almost any video, so "..." there is only a pause
    cut = 200 if min(sizes) >= 3 else 0
    spots = {(i, i) for i in range(len(words))}
    for part in parts:
        if isinstance(part, str):
            spots = {(s, e + 1) for s, e in spots if e < len(words) and words[e] == part}
            more = spots
            # "than than than" is a stumble, and may be quoted as one "than". "4 4" is a number
            while more and not part[0].isdigit():
                more = {(s, e + 1) for s, e in more if e < len(words) and words[e] == part} - spots
                spots |= more
        else:
            reach = 3 if part is FIX else cut
            after = set()
            for s, e in spots:
                for end in range(e, min(e + reach, len(words)) + 1):
                    after.add((s, end))
                    if keep_no and end < len(words) and NO.fullmatch(words[end]):
                        break
            spots = after
    # A stumble on the first word: the quote starts at the last one
    spots = {(s, e) for s, e in spots if (s + 1, e) not in spots or words[s] != words[s + 1]}
    if keep_no:  # "..." at an end of the quote: look at the words next to it
        spots = {(s, e) for s, e in spots if not any(map(NO.fullmatch, [
            *(words[max(0, s - NEAR):s] if cut_before else []), *(words[e:e + NEAR] if cut_after else [])]))}
    return spots


def blocks(text: str):
    """(line number, text) of each paragraph, list item, heading and table row, without code."""
    block, start, fence = [], 0, ""
    for number, line in enumerate([*text.splitlines(), ""], 1):
        line = re.sub(r"^\s*(?:>\s?)+", "", line)
        mark = re.match(r"\s*(\x60{3,}|~{3,})(.*)", line)
        if fence:
            if mark and mark[1].startswith(fence) and not mark[2].strip():
                fence = ""
            continue
        if mark or not line.strip() or NEW_BLOCK.match(line):
            if block:
                yield start, "\n".join(block)
            block = []
        if mark:
            fence, opened = mark[1], number
        elif line.strip():
            if not block:
                start = number
            block.append(line)
            if line.lstrip().startswith("#"):  # a heading is one line
                yield start, line
                block = []
    if fence:
        yield opened, None


def video_end(work: Path) -> int:
    """The length of the video in seconds, or 0 when no file here says it. A picture can come after the last word."""
    for name, keys in (("video_data.json", ("metadata", "duration")),
                       ("manifest.json", ("source", "media", "duration_seconds")),
                       ("speech/manifest.json", ("source", "media", "duration_seconds"))):
        try:
            value = json.loads((work / name).read_text(encoding="utf-8"))
            for key in keys:
                value = value[key]
            if length := seconds(value) if isinstance(value, str) else int(value):
                return length
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return 0


def check(text: str, words: list, times: list, end: int = 0) -> tuple:
    """(problems, things to look at by hand), each a list of (line number, message)."""
    bad, look = [], []
    last = max((t for t in times if t is not None), default=None)
    for start, block in blocks(text):
        if block is None:
            bad.append((start, "this code block never ends, so the text after it was not checked"))
            continue
        block = re.sub(r"(?<!\x60)(\x60+)(?!\x60)(.+?)(?<!\x60)\1(?!\x60)",
                       lambda m: re.sub(r"[^\n]", " ", m[0]), block, flags=re.S)
        block = re.sub(r"\[([^\]]*)\]\([^)\s]*\)", r"\1", block)  # a link: keep its text
        block = re.sub("[“”]", '"', block)

        def at(position):
            return start + block.count("\n", 0, position)

        if block.count('"') % 2:
            bad.append((at(block.rindex('"')), "a quote mark here has no partner"))
            continue
        quotes = []
        for match in re.finditer(r'"([^"]*)"', block):
            shown = " ".join(match[0].split())
            if match[1] != match[1].strip():
                bad.append((at(match.start()), f"marks do not pair up, use 'single' ones inside a quote: {shown}"))
                continue
            parts = read_quote(match[1])
            if parts is not None and not any(isinstance(p, str) for p in parts):
                continue
            spots = find(parts, words) if parts else set()
            quotes.append((match.start(), shown, spots))
            if not spots:
                why = "not in the transcript" if parts else "too much of it is marked as a caption fix"
                bad.append((at(match.start()), f"{why}: {shown}"))
                continue
            if CUT in parts:
                clean = {s for s, _ in find(parts, words, keep_no=True)}
                ends = {s: min(e for t, e in spots if t == s) for s, _ in spots if s not in clean}
                heard = " | ".join(" ".join(words[max(0, s - NEAR):ends[s] + NEAR]) for s in sorted(ends)[:3])
                if ends:
                    look.append((at(match.start()), f'"..." leaves out a word like "not": {shown} / transcript: {heard}'))
            if FIX in parts:
                ends = {s: max(s + len(parts), min(e for t, e in spots if t == s)) for s, _ in spots}
                heard = " | ".join(" ".join(words[max(0, s - 3):ends[s] + 3]) for s in sorted(ends)[:3])
                look.append((at(match.start()), f"caption fix: {shown} / transcript: {heard}"))

        rest = re.sub(r'"[^"]*"', lambda m: re.sub(r"[^\n]", " ", m[0]), block)
        for match in NOTE_TIME.finditer(rest):
            before = rest[:match.start()]
            if re.fullmatch(r"\W*Duration[^\w\"]+", block[:match.start()].split("\n")[-1]):
                continue
            time = seconds(match[1])
            if VERSE.search(before):
                look.append((at(match.start()), f"{match[1]} read as a verse or name, not as a time"))
            elif last is None:
                bad.append((at(match.start()), f"{match[1]}: the transcript has no times, so leave this out"))
            elif time > (max(last, end) if end else last + 60):
                bad.append((at(match.start()), f"{match[1]} is after the video ends"))
            elif quotes:
                # "quote" (46:37) goes with the quote before it. Any other time does too when nothing
                # but marks is between, unless the text starts with a time, as in At 46:37 "quote"
                prior = [q for q in quotes if q[0] < match.start()]
                later = quotes[len(prior):]
                between = rest[prior[-1][0]:match.start()] if prior else ""
                beside = prior and (re.fullmatch(r"[^()\[\].]*\([^()]*", between) or (
                    NOTE_TIME.search(rest).start() > quotes[0][0] and re.fullmatch(r"[^\w.]*", between)))
                _, shown, spots = later[0] if later and not beside else prior[-1]
                heard = sorted({times[s] for s, _ in spots if s < len(times) and times[s] is not None})
                if heard and min(abs(time - h) for h in heard) > 60:
                    real = ", ".join(format_timestamp(h) for h in heard[:3])
                    bad.append((at(match.start()), f"{match[1]} is wrong for {shown}, said at {real}"))
            else:
                line = max((t for t in times if t <= time), default=times[0])
                heard = " ".join(words[times.index(line):][:25])
                look.append((at(match.start()), f"{match[1]} has no quote beside it / transcript: {heard}"))
    return bad, look


def main(work: Path) -> int:
    missing = [n for n in ("transcript.md", *NAMES) if not (work / n).is_file()]
    if missing:
        sys.exit(f"Nothing checked. Missing in {work}: {', '.join(missing)}")
    words, times = read_transcript((work / "transcript.md").read_text(encoding="utf-8"))
    if not words:
        sys.exit("Nothing checked. transcript.md has no words.")
    failed = 0
    for name in NAMES:
        bad, look = check((work / name).read_text(encoding="utf-8"), words, times, video_end(work))
        failed += len(bad)
        for kind, found in (("WRONG", bad), ("LOOK", look)):
            for number, message in found:
                print(f"{kind} {name}:{number}: {message}")
    print(f"{failed} wrong." if failed else "Every quote is in the transcript, and no time is wrong.")
    return 1 if failed else 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(Path(sys.argv[1]).expanduser()))
