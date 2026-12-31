#!/usr/bin/env python3
"""test_keep_write.py -- no chat's hand-off is ever lost. Run: python3 test_keep_write.py"""

import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent / "keep_write.py"


def start(target, text, chat):
    draft = target.parent.parent / ("draft-%s.md" % (chat or "none"))
    draft.write_text(text, encoding="utf-8")
    return subprocess.Popen([sys.executable, str(SCRIPT), str(target), str(draft), "--chat", chat],
                            stdout=subprocess.PIPE, universal_newlines=True)


def put(target, text, chat, code=0):
    proc = start(target, text, chat)
    out = proc.communicate()[0]
    assert proc.returncode == code, out
    return out


def everything(docs):
    return "\n".join(p.read_text(encoding="utf-8") for p in docs.rglob("*.md"))


def main():
    with tempfile.TemporaryDirectory(prefix="spl-keep-write-") as tmp:
        docs = Path(tmp) / "repo" / "docs"
        docs.mkdir(parents=True)
        hand, notes, old = docs / "handoff.md", docs / "notes.md", docs / "next-notes.md"
        kept = docs / "handoffs"

        # Another chat left a hand-off and two prompts.
        hand.write_text("A's hand-off\n")
        notes.write_text("A's notes\n")
        old.write_text("A's next prompt\n")
        out = put(hand, "B's hand-off\n", "chat-b")
        put(notes, "B's notes\n", "chat-b")
        assert "KEPT" in out and len(list(kept.iterdir())) == 2
        first = next(kept.glob("kept-handoff-*"))
        assert first.read_text() == "A's hand-off\n" and "handoffs/" + first.name in hand.read_text()
        assert next(kept.glob("kept-notes-*")).read_text() == "A's notes\n"
        assert old.read_text() == "A's next prompt\n"

        # The same chat again: its own text is replaced, A's stays listed once.
        out = put(hand, hand.read_text().replace("B's hand-off", "B's second hand-off"), "chat-b")
        text = hand.read_text()
        assert "KEPT" not in out and len(list(kept.iterdir())) == 2
        assert "B's second" in text and text.count(first.name) == 1 and text.count("keep_write chat=") == 1

        # Somebody changed B's file: B's next write keeps that version.
        hand.write_text(text.replace("B's second hand-off", "B's second hand-off, and C's line"))
        put(hand, "B's third\n", "chat-b")
        assert "and C's line" in everything(kept)

        # No id: nothing counts as one's own.
        put(hand, "no id one\n", "")
        put(hand, "no id two\n", "")
        assert "B's third" in everything(kept) and "no id one" in everything(kept)

        # An id with other characters is no id: a_b and ab are two chats.
        put(hand, "from a_b\n", "a_b")
        put(hand, "from ab\n", "ab")
        assert "from a_b" in everything(kept)

        # A run that was killed left its kept file: the next hand-off names it.
        (kept / "kept-handoff-29990101-000000-killed.md").write_text("left by a killed run\n")
        put(hand, "after the kill\n", "chat-d")
        text = hand.read_text()
        assert "29990101-000000-killed" in text and text.count("- `handoffs/kept-") == 5
        assert not list(docs.glob(".*"))

        # An empty draft changes nothing.
        before = hand.read_text()
        put(hand, "\n", "chat-b", code=1)
        assert hand.read_text() == before

        # Twelve chats at the same moment: every text is somewhere, and every kept file is whole.
        procs = [start(hand, "racer %02d start\n%s\nracer %02d end\n" % (i, "x" * 5000, i), "racer-%02d" % i)
                 for i in range(12)]
        for p in procs:
            out = p.communicate()[0]
            assert p.returncode == 0, out
        text = everything(docs)
        for i in range(12):
            assert text.count("racer %02d start" % i) == 1 and text.count("racer %02d end" % i) == 1, i
        assert "after the kill" in text and not list(docs.glob(".*"))
    print("PASS: every chat's text was kept")


if __name__ == "__main__":
    main()
