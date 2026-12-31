#!/usr/bin/env python3
"""spl-email-forge validator. Blocks sends that would break in real inboxes.

Usage: python3 validate.py email.html email.txt
Exit 0 = PASS. Exit 1 = FAIL (reasons printed). WARN lines do not block.
Stdlib only. No dependencies.
"""
import pathlib
import re
import sys
from html.parser import HTMLParser

CLIP_HARD = 102_000   # Gmail clips around 102 KB of source
CLIP_SOFT = 80_000    # safe target

NAMED = {"white": "#ffffff", "black": "#000000", "red": "#ff0000", "green": "#008000",
         "blue": "#0000ff", "gray": "#808080", "grey": "#808080", "silver": "#c0c0c0",
         "yellow": "#ffff00", "navy": "#000080"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
        "source", "track", "wbr"}


def parse_color(raw):
    c = NAMED.get(raw.strip().lower(), raw.strip().lower())
    if m := re.match(r"#([0-9a-f]{3})$", c):
        return tuple(int(ch * 2, 16) for ch in m.group(1))
    if m := re.match(r"#([0-9a-f]{6})$", c):
        return tuple(int(m.group(1)[n:n + 2], 16) for n in (0, 2, 4))
    if m := re.match(r"rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)", c):
        return tuple(int(float(g)) for g in m.groups())
    return None


def luminance(rgb):
    r, g, b = (s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4
               for s in (n / 255 for n in rgb))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


class ContrastAudit(HTMLParser):
    """Finds text that is unreadable once a client drops gradients.

    Limit: inline styles only, so colors set in a <style> block are not checked.
    """

    def __init__(self):
        super().__init__()
        self.open = []  # (tag, solid background behind its text or None)
        self.problems = []

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        style = {k.strip().lower(): v.strip() for k, _, v in
                 (part.partition(":") for part in a.get("style", "").split(";"))}
        short = style.get("background", "")
        gradient = "gradient(" in (short + style.get("background-color", "")).lower()
        before = re.split(r"[\w-]*gradient\(", short, flags=re.IGNORECASE)[0]
        candidates = [style.get("background-color", ""), a.get("bgcolor", ""), before,
                      *before.replace(",", " ").split()]
        solid = next((c for c in map(parse_color, candidates) if c), None)
        if gradient and solid is None:
            self.problems.append(f"<{tag}> has a CSS gradient with no solid background-color: "
                                 "Outlook drops gradients, so light text on it vanishes")
        back = solid or (self.open[-1][1] if self.open else None)
        if tag not in VOID:
            self.open.append((tag, back))

        color = parse_color(style.get("color", ""))
        if color is None:
            return
        if back is None:
            if luminance(color) > 0.5:
                self.problems.append(f"<{tag}> has light text {style['color']} with no solid "
                                     "background behind it")
            return
        px = re.match(r"([\d.]+)px", style.get("font-size", ""))
        need = 3.0 if tag in ("h1", "h2") or (px and float(px.group(1)) >= 24) else 4.5
        low, high = sorted((luminance(color), luminance(back)))
        ratio = (high + 0.05) / (low + 0.05)
        if ratio < need:
            self.problems.append(f"<{tag}> text {style['color']} on #{bytes(back).hex()} has "
                                 f"contrast {ratio:.2f}:1, below {need}:1")

    def handle_endtag(self, tag):
        for n in range(len(self.open) - 1, -1, -1):
            if self.open[n][0] == tag:
                del self.open[n:]
                return


def check(html_path: str, text_path: str):
    fails, warns = [], []
    hp, tp = pathlib.Path(html_path), pathlib.Path(text_path)

    if not hp.exists() or hp.stat().st_size == 0:
        fails.append("email.html missing or empty")
    if not tp.exists() or tp.stat().st_size == 0:
        fails.append("email.txt missing or empty (plain-text part is mandatory)")
    if fails:
        return fails, warns, 0

    html = hp.read_text(encoding="utf-8", errors="replace")
    low = html.lower()
    flat = re.sub(r"\s+", "", low)
    size = len(html.encode("utf-8"))

    if re.search(r"\{\{\s*\w+\s*\}\}", html + tp.read_text(encoding="utf-8", errors="replace")):
        fails.append("unfilled {{placeholder}} left in the email")
    if size >= CLIP_HARD:
        fails.append(f"HTML is {size:,} bytes: Gmail clips at ~102 KB")
    elif size >= CLIP_SOFT:
        warns.append(f"HTML is {size:,} bytes: over the 80 KB safe target")

    if re.search(r"<link[^>]+rel=[\"']?stylesheet", low):
        fails.append("external stylesheet <link> found: email clients strip it")
    if "@import" in low:
        fails.append("CSS @import found: stripped by email clients")
    if "<script" in low:
        fails.append("<script> tag found: removed by all email clients")
    if "<style" in low:
        warns.append("<style> block present: Gmail may strip it entirely; "
                     "keep all critical CSS inline and the block under 8,192 chars")
    if re.search(r"style=[\"'][^\"']*display\s*:\s*(flex|grid)", low):
        fails.append("flex/grid used for layout: unreliable in email, use tables")

    for m in re.finditer(r"<img\b[^>]*>", html, re.IGNORECASE):
        tag = m.group(0)
        head = tag[:70].replace("\n", " ")
        src = re.search(r"src=[\"']([^\"']+)", tag, re.IGNORECASE)
        if not src or not src.group(1).lower().startswith("https://"):
            fails.append(f"<img> without absolute https:// src: {head}")
        if not re.search(r"alt=[\"'][^\"']+[\"']", tag, re.IGNORECASE):
            fails.append(f"<img> missing non-empty alt: {head}")
        if not re.search(r"\bwidth=", tag, re.IGNORECASE) or \
           not re.search(r"\bheight=", tag, re.IGNORECASE):
            warns.append(f"<img> missing explicit width/height: {head}")

    if 'name="color-scheme"' not in low:
        fails.append('missing <meta name="color-scheme">')
    if 'name="supported-color-schemes"' not in low:
        fails.append('missing <meta name="supported-color-schemes">')

    if "display:none" not in flat or "max-height:0" not in flat:
        warns.append("no hidden preheader detected (display:none + max-height:0)")

    if re.search(r"<a\b[^>]*style=[\"'][^\"']*background-color", low) and \
       "v:roundrect" not in low and "mso-padding-alt" not in low:
        warns.append("styled button <a> without an Outlook fallback: "
                     "Outlook desktop will degrade it")

    audit = ContrastAudit()
    audit.feed(html)
    fails += dict.fromkeys("READABILITY: " + p for p in audit.problems)

    return fails, warns, size


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: validate.py <email.html> <email.txt>")
        return 2
    fails, warns, size = check(sys.argv[1], sys.argv[2])
    for f in fails:
        print(f"FAIL  {f}")
    for w in warns:
        print(f"WARN  {w}")
    verdict = "FAIL" if fails else "PASS"
    extra = f" ({size:,} bytes)" if size else ""
    print(f"RESULT: {verdict}{extra}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
