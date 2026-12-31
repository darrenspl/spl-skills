#!/usr/bin/env python3
"""spl-email-forge: send via Mailgun HTTP API. Stdlib only.

Env:
  MAILGUN_API_KEY   required
  MAILGUN_DOMAIN    required, like mail.example.com
  MAILGUN_FROM      required, like "My App <hello@mail.example.com>"
  MAILGUN_API_BASE  required: https://api.mailgun.net (US) or https://api.eu.mailgun.net (EU)
  MAILGUN_REPLY_TO  optional: sets h:Reply-To

Usage:
  python3 send_mailgun.py --to a@example.com --subject "Hi" [--html email.html] [--text email.txt] [--dry-run] [--yes]

Shows the recipient and subject, then asks for a yes. With no terminal to ask in, it
stops with exit code 3. Add --yes only after the user said yes to this exact email.
"""
import argparse
import base64
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request
import uuid

import validate


def multipart(fields):
    boundary = "forge" + uuid.uuid4().hex
    parts = []
    for key, value in fields:
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{key}"\r\n\r\n'
            f"{value}\r\n"
        )
    parts.append(f"--{boundary}--\r\n")
    return boundary, "".join(parts).encode("utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--to", required=True)
    ap.add_argument("--subject", required=True)
    ap.add_argument("--cc", default="", help="optional CC address")
    ap.add_argument("--html", default="email.html")
    ap.add_argument("--text", default="email.txt")
    ap.add_argument("--dry-run", action="store_true",
                    help="print the request without sending")
    ap.add_argument("--yes", action="store_true",
                    help="the user already said yes to this recipient and subject")
    args = ap.parse_args()

    if any(c in value for value in (args.to, args.cc, args.subject) for c in "\r\n"):
        print("A recipient or subject cannot hold a line break", file=sys.stderr)
        return 2

    needed = ["MAILGUN_DOMAIN", "MAILGUN_FROM", "MAILGUN_API_BASE"]
    if not args.dry_run:
        needed.insert(0, "MAILGUN_API_KEY")
    missing = [name for name in needed if not os.environ.get(name)]
    if missing:
        print("Not sent. Set these environment variables first: " + ", ".join(missing),
              file=sys.stderr)
        return 2

    fails = validate.check(args.html, args.text)[0]
    if fails:
        print("Not sent. The email failed the check:\n" + "\n".join(fails), file=sys.stderr)
        return 1

    key = os.environ.get("MAILGUN_API_KEY")
    domain = os.environ["MAILGUN_DOMAIN"]
    base = os.environ["MAILGUN_API_BASE"].rstrip("/")
    sender = os.environ["MAILGUN_FROM"]
    reply_to = os.environ.get("MAILGUN_REPLY_TO", "")

    fields = [
        ("from", sender),
        ("to", args.to),
        ("subject", args.subject),
        ("html", pathlib.Path(args.html).read_text(encoding="utf-8")),
        ("text", pathlib.Path(args.text).read_text(encoding="utf-8")),
        ("o:tracking", "no"),
    ]
    if args.cc:
        fields.append(("cc", args.cc))
    if reply_to:
        fields.append(("h:Reply-To", reply_to))

    endpoint = f"{base}/v3/{domain}/messages"

    if args.dry_run:
        preview = [(k, (v[:60] + "...") if len(v) > 60 else v) for k, v in fields]
        print(json.dumps({"endpoint": endpoint, "fields": preview}, indent=2))
        return 0

    print(f"From:    {sender}\nTo:      {args.to}\nCc:      {args.cc or '(none)'}\n"
          f"Subject: {args.subject}", flush=True)
    if not args.yes:
        if not sys.stdin.isatty():
            print("Not sent. Ask the user, then run this again with --yes.", file=sys.stderr)
            return 3
        try:
            answer = input("Send this email? Type yes: ")
        except EOFError:
            answer = ""
        if answer.strip().lower() != "yes":
            print("Not sent.", file=sys.stderr)
            return 3

    boundary, body = multipart(fields)
    req = urllib.request.Request(endpoint, data=body, method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    auth = base64.b64encode(f"api:{key}".encode()).decode()
    req.add_header("Authorization", f"Basic {auth}")

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            print(resp.status, resp.read().decode())
        return 0
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}: {e.read().decode()}", file=sys.stderr)
        return 1
    except urllib.error.URLError as e:
        print(f"Network error: {e.reason}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
