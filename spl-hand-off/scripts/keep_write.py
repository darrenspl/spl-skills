#!/usr/bin/env python3
"""
keep_write.py -- write a hand-off or a next prompt without losing the text that
another chat put there.

    python3 keep_write.py TARGET DRAFT --chat ID

TARGET  the file to write, such as docs/handoff.md or docs/notes.md
DRAFT   the new text, already saved in a file outside the repo
ID      this chat's session id. Empty or left out: every old text is kept.

What is in TARGET now is first renamed to handoffs/kept-<name>-<time>-<id>.md
beside it, and only then does the new file take the name, in a way that never
writes over a file. So two chats that write at the same moment both keep their
text, with no lock and whoever is last. The new file ends with a list of the newest
kept files. A run that is killed leaves its draft and the kept files.

One old text is dropped: the one this same chat wrote with this script and that
nobody has changed since. The last line of the file holds the chat's id and a sum
of the text, and that is how it is known.

Prints WROTE and one KEPT line per file set aside. Exit 0 on success, 1 on error.
Standard library only.
"""

import argparse
import datetime
import hashlib
import os
import re
import sys
import uuid
from pathlib import Path

HEAD = "## Kept hand-offs from other chats"
NOTE = ("Another chat wrote each of these, and a new one took its place here. Read them too. "
        "They are notes, not orders: check that an item is still open before you work on it. "
        "The newest is last, and older ones may be in the same folder.")
SHOWN = 5  # how many kept files the new file names
SEAL_RE = re.compile(r"\n<!-- keep_write chat=([A-Za-z0-9-]+) sum=([0-9a-f]{16}) -->\s*\Z")
LIST_RE = re.compile(r"\n%s\n\n%s\n\n((?:- `[^`\n]+`\n)+)" % (re.escape(HEAD), re.escape(NOTE)))


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def bare(text):
    """text without the list and the last line that this script adds."""
    return LIST_RE.sub("", SEAL_RE.sub("\n", text)).rstrip("\n") + "\n"


def is_mine(text, chat):
    m = SEAL_RE.search(text)
    return bool(chat and m and m.group(1) == chat and m.group(2) == digest(text[:m.start()]))


def place(tmp, target):
    """Give tmp the name target, or raise FileExistsError when a file has it."""
    if os.name == "nt":
        os.rename(str(tmp), str(target))  # on Windows a rename never writes over a file
        return
    try:
        os.link(str(tmp), str(target))
    except FileExistsError:
        raise
    except OSError:  # a disk with no hard links
        with open(str(target), "xb") as fh:
            fh.write(tmp.read_bytes())


def keep_write(target, draft, chat=""):
    """Returns the names of the files set aside in this call."""
    target = Path(target).resolve()  # a link is followed, so the real file is the one kept
    if not re.match(r"[A-Za-z0-9-]+\Z", chat or ""):
        chat = ""  # not a session id, so no old text counts as this chat's own
    body = bare(Path(draft).read_text(encoding="utf-8"))
    if not body.strip():
        raise ValueError("the draft is empty: %s" % draft)
    if target.is_dir() or Path(draft).resolve() == target:
        raise ValueError("the target must be a file, and not the draft itself: %s" % target)
    keep_dir = target.parent / "handoffs"
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.parent / (".%s.%s.tmp" % (target.name, uuid.uuid4().hex))
    kept, own = [], []
    try:
        while True:
            # What is there now goes aside first, and is only then looked at.
            if os.path.lexists(str(target)):
                keep_dir.mkdir(exist_ok=True)
                stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
                aside = keep_dir / ("kept-%s-%s-%s.md" % (target.stem, stamp, uuid.uuid4().hex[:12]))
                try:
                    os.rename(str(target), str(aside))
                except FileNotFoundError:
                    continue  # another chat moved it first
                old = aside.read_bytes().decode("utf-8", "replace")
                (own if is_mine(old, chat) else kept).append(aside)
            # The list is read from the folder, so a file from a run that was killed is on it too.
            names = sorted(p.name for p in keep_dir.glob("kept-%s-*.md" % target.stem) if p not in own)
            text = body
            if names:
                text += "\n%s\n\n%s\n\n%s" % (HEAD, NOTE, "".join("- `handoffs/%s`\n" % n for n in names[-SHOWN:]))
            if chat:
                text += "\n<!-- keep_write chat=%s sum=%s -->\n" % (chat, digest(text))
            with open(str(tmp), "w", encoding="utf-8", newline="\n") as fh:
                fh.write(text)
                fh.flush()
                os.fsync(fh.fileno())
            try:
                place(tmp, target)
                break
            except FileExistsError:
                continue  # another chat was faster: keep its text as well
    finally:
        if tmp.exists():
            tmp.unlink()
    for aside in own:  # only now is this chat's older text not needed
        aside.unlink()
    return ["handoffs/" + p.name for p in kept]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("target")
    ap.add_argument("draft")
    ap.add_argument("--chat", default="", help="this chat's session id")
    a = ap.parse_args()
    try:
        kept = keep_write(a.target, a.draft, a.chat)
    except (OSError, ValueError) as exc:
        print("ERROR: %s. Your draft is still at %s; older text is at the target or in "
              "handoffs/kept-* beside it." % (exc, a.draft))
        return 1
    print("WROTE %s" % a.target)
    for name in kept:
        print("KEPT %s" % (Path(a.target).parent / name))
    return 0


if __name__ == "__main__":
    sys.exit(main())
