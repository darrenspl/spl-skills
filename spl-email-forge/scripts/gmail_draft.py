#!/usr/bin/env python3
"""spl-email-forge: create a faithful Gmail draft via raw MIME.

Skips the Gmail MCP create_draft tool, which has stripped images and changed URLs.
Builds multipart/alternative MIME and POSTs it to users.drafts.create.

Env:
  GMAIL_OAUTH_TOKEN  required (scope gmail.compose or gmail.modify;
                     access tokens expire roughly hourly)

Usage:
  python3 gmail_draft.py --to a@example.com --subject "Hi" [--html email.html] [--text email.txt]
"""
import argparse
import base64
import email.header
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request
import uuid

import validate


def b64(body: str) -> str:
    return base64.encodebytes(body.encode("utf-8")).decode().replace("\n", "\r\n")


def build_mime(to: str, subject: str, text: str, html: str) -> str:
    b = "forge_" + uuid.uuid4().hex
    if not subject.isascii():
        subject = email.header.Header(subject, "utf-8").encode(linesep="\r\n")
    return "\r\n".join([
        f"To: {to}",
        f"Subject: {subject}",
        "MIME-Version: 1.0",
        f'Content-Type: multipart/alternative; boundary="{b}"',
        "",
        f"--{b}",
        'Content-Type: text/plain; charset="UTF-8"',
        "Content-Transfer-Encoding: base64",
        "",
        b64(text),
        "",
        f"--{b}",
        'Content-Type: text/html; charset="UTF-8"',
        "Content-Transfer-Encoding: base64",
        "",
        b64(html),
        "",
        f"--{b}--",
        "",
    ])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--to", required=True)
    ap.add_argument("--subject", required=True)
    ap.add_argument("--html", default="email.html")
    ap.add_argument("--text", default="email.txt")
    args = ap.parse_args()

    if any(c in value for value in (args.to, args.subject) for c in "\r\n"):
        print("A recipient or subject cannot hold a line break", file=sys.stderr)
        return 2

    token = os.environ.get("GMAIL_OAUTH_TOKEN")
    if not token:
        print("GMAIL_OAUTH_TOKEN not set", file=sys.stderr)
        return 2

    fails = validate.check(args.html, args.text)[0]
    if fails:
        print("No draft made. The email failed the check:\n" + "\n".join(fails), file=sys.stderr)
        return 1

    mime = build_mime(
        args.to,
        args.subject,
        pathlib.Path(args.text).read_text(encoding="utf-8"),
        pathlib.Path(args.html).read_text(encoding="utf-8"),
    )
    raw = base64.urlsafe_b64encode(mime.encode("utf-8")).decode().rstrip("=")

    req = urllib.request.Request(
        "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
        data=json.dumps({"message": {"raw": raw}}).encode("utf-8"),
        method="POST",
    )
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Content-Type", "application/json")

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = json.loads(resp.read().decode())
            print(resp.status, json.dumps(body, indent=2))
            draft_id = body.get("id", "")
            if draft_id:
                print(f"Draft created: open Gmail drafts, review, press Send. id={draft_id}")
        return 0
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}: {e.read().decode()}", file=sys.stderr)
        return 1
    except urllib.error.URLError as e:
        print(f"Network error: {e.reason}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
