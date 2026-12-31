#!/usr/bin/env python3
"""Make, prove, and use an undo for one destructive step (references/undo-first.md).

  undo_snapshot.py save --slug NAME PATH [PATH ...]   back up, then prove by scratch restore
  undo_snapshot.py verify DIR                         prove an existing backup again
  undo_snapshot.py restore DIR                        put the files back (current copies moved aside first)
  undo_snapshot.py keep DIR                           mark a backup as no longer needed
  undo_snapshot.py prune [--days 14]                  remove kept backups older than N days

Backups live in ~/.spl-go-undo/<YYYY-MM-DD-HHMMSS>-<slug>/ (override: SPL_GO_UNDO_ROOT).
Exit 0 only when the backup was restored to scratch and every file matched.
Standard library only.
"""
import argparse
import hashlib
import json
import os
import shutil
import stat
import sys
import tempfile
import tarfile
import time
from datetime import datetime

FLOOR_BYTES = 20 * 1024**3
FLOOR_FRACTION = 0.10
POSIX = os.name == "posix"
HELPER = os.path.realpath(os.path.abspath(__file__))


def undo_root():
    return os.path.realpath(os.environ.get("SPL_GO_UNDO_ROOT") or os.path.expanduser("~/.spl-go-undo"))


def fail(msg):
    print(f"REFUSED: {msg}", file=sys.stderr)
    sys.exit(2)


def inside(child, parent):
    child, parent = os.path.realpath(child), os.path.realpath(parent)
    return child == parent or child.startswith(parent.rstrip(os.sep) + os.sep)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def entry(path):
    st = os.lstat(path)
    mode = stat.S_IMODE(st.st_mode) if POSIX else None
    if stat.S_ISLNK(st.st_mode):
        return {"type": "link", "target": os.readlink(path)}
    if stat.S_ISDIR(st.st_mode):
        return {"type": "dir", "mode": mode}
    if not stat.S_ISREG(st.st_mode):
        fail(f"{path} is a special file (pipe, socket, or device)")
    return {"type": "file", "mode": mode, "size": st.st_size, "sha256": sha256(path)}


def inventory(src):
    """Map relative path -> entry for everything under src (src itself is '.')."""
    out = {".": entry(src)}
    if os.path.isdir(src) and not os.path.islink(src):
        for dirpath, dirnames, filenames in os.walk(src, followlinks=False):
            for name in dirnames + filenames:
                full = os.path.join(dirpath, name)
                out[os.path.relpath(full, src).replace(os.sep, "/")] = entry(full)
    return out


def refuse_checks(src, root):
    if not os.path.lexists(src):
        fail(f"{src} does not exist")
    real = os.path.realpath(src)
    if os.path.dirname(real) == real:
        fail(f"{src} is a filesystem root")
    if inside(root, real):
        fail(f"{src} holds the undo folder {root}")
    if inside(real, root):
        fail(f"{src} is inside the undo folder")
    if inside(HELPER, real):
        fail(f"{src} holds the restore helper {HELPER}")
    if os.path.basename(real) == "undo-log.md" or os.path.exists(os.path.join(real, "docs", "undo-log.md")):
        fail(f"{src} holds an undo log")
    if os.path.ismount(real):
        fail(f"{src} is a mount point")
    if os.path.isdir(real) and not os.path.islink(src):
        for dirpath, dirnames, _ in os.walk(real, followlinks=False):
            for d in dirnames:
                if os.path.ismount(os.path.join(dirpath, d)):
                    fail(f"{os.path.join(dirpath, d)} is a mount inside {src}")


def tree_bytes(src):
    if not os.path.isdir(src) or os.path.islink(src):
        return os.lstat(src).st_size
    total = 0
    for dirpath, _, filenames in os.walk(src, followlinks=False):
        for name in filenames:
            total += os.lstat(os.path.join(dirpath, name)).st_size
    return total


def extract(tar_path, dest):
    with tarfile.open(tar_path) as tf:
        # our own archive, sha256-checked: keep every permission bit
        if hasattr(tarfile, "fully_trusted_filter"):
            tf.extractall(dest, filter="fully_trusted")
        else:
            tf.extractall(dest)


def compare(expected, actual_root):
    actual = inventory(actual_root)
    problems = []
    for rel, want in expected.items():
        got = actual.get(rel)
        if got is None:
            problems.append(f"missing {rel}")
        elif got != want:
            problems.append(f"differs {rel}")
    for rel in actual.keys() - expected.keys():
        problems.append(f"extra {rel}")
    return problems


def prove(undo_dir):
    with open(os.path.join(undo_dir, "manifest.json"), encoding="utf-8") as f:
        man = json.load(f)
    tar_path = os.path.join(undo_dir, "backup.tar")
    if sha256(tar_path) != man["tar_sha256"]:
        print("PROOF FAILED: backup.tar changed since it was made", file=sys.stderr)
        return False
    scratch = os.path.join(undo_dir, ".scratch")
    shutil.rmtree(scratch, ignore_errors=True)
    try:
        extract(tar_path, scratch)
        problems = []
        for i, src in enumerate(man["sources"]):
            problems += [f"{src['path']}: {p}" for p in compare(src["entries"], os.path.join(scratch, f"src{i}"))]
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    files = sum(1 for s in man["sources"] for e in s["entries"].values() if e["type"] == "file")
    if problems:
        print("PROOF FAILED:", *problems[:20], sep="\n  ", file=sys.stderr)
        return False
    if not files:
        print("PROOF FAILED: the backup holds no files", file=sys.stderr)
        return False
    print(f"PROVEN: {len(man['sources'])} path(s), {files} file(s) restored to scratch and matched")
    return True


def cmd_save(args):
    root = undo_root()
    for p in args.paths:
        if ".." in p.replace(os.sep, "/").split("/"):
            fail(f"{p} holds '..', which can point somewhere else through a link: give the full path")
    srcs = [os.path.abspath(p) for p in args.paths]
    for s in srcs:
        refuse_checks(s, root)
    os.makedirs(root, exist_ok=True)
    need = sum(tree_bytes(s) for s in srcs)
    usage = shutil.disk_usage(root)
    floor = max(FLOOR_BYTES, int(usage.total * FLOOR_FRACTION))
    if usage.free - 2 * need < floor:
        fail(f"backup of {need} bytes would leave less than {floor} bytes free")
    stamp = datetime.now().strftime("%Y-%m-%d-%H%M%S")
    slug = "".join(c if c.isalnum() or c in "-_" else "-" for c in args.slug)[:60]
    undo_dir = os.path.join(root, f"{stamp}-{slug}")
    os.makedirs(undo_dir)
    sources = [{"path": s, "parent_real": os.path.realpath(os.path.dirname(s)), "entries": inventory(s)}
               for s in srcs]
    tar_path = os.path.join(undo_dir, "backup.tar")
    with tarfile.open(tar_path, "w") as tf:
        for i, s in enumerate(srcs):
            tf.add(s, arcname=f"src{i}", recursive=True)
    man = {
        "created": stamp, "slug": slug, "sources": sources, "kept": False,
        "tar_sha256": sha256(tar_path),
        "restore": f"python3 {os.path.abspath(__file__)} restore {undo_dir}",
    }
    with open(os.path.join(undo_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1)
    if sum(len(s["entries"]) for s in sources) == 0 or not prove(undo_dir):
        sys.exit(1)
    print(f"UNDO_DIR={undo_dir}")
    print(f"RESTORE={man['restore']}")


def cmd_verify(args):
    sys.exit(0 if prove(os.path.abspath(args.dir)) else 1)


def cmd_restore(args):
    undo_dir = os.path.abspath(args.dir)
    if not prove(undo_dir):
        sys.exit(1)
    with open(os.path.join(undo_dir, "manifest.json"), encoding="utf-8") as f:
        man = json.load(f)
    for src in man["sources"]:
        # backups made before parent_real existed skip this check
        if src.get("parent_real") and os.path.realpath(os.path.dirname(src["path"])) != src["parent_real"]:
            fail(f"parent of {src['path']} now resolves somewhere else (a symlink changed); restore by hand")
    # restoring puts live copies in this folder, so it must never be pruned on the old date
    man["kept"] = False
    with open(os.path.join(undo_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1)
    aside = None
    scratch = os.path.join(undo_dir, ".restore")
    shutil.rmtree(scratch, ignore_errors=True)
    extract(os.path.join(undo_dir, "backup.tar"), scratch)
    for i, src in enumerate(man["sources"]):
        dest = src["path"]
        if os.path.lexists(dest):
            aside = aside or tempfile.mkdtemp(prefix="pre-restore-", dir=undo_dir)
            shutil.move(dest, os.path.join(aside, f"src{i}"))
            print(f"moved current {dest} to {aside}/src{i}")
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.move(os.path.join(scratch, f"src{i}"), dest)
        problems = compare(src["entries"], dest)
        if problems:
            print(f"RESTORE MISMATCH {dest}:", *problems[:20], sep="\n  ", file=sys.stderr)
            sys.exit(1)
        print(f"RESTORED {dest}")
    shutil.rmtree(scratch, ignore_errors=True)


def cmd_keep(args):
    path = os.path.join(os.path.abspath(args.dir), "manifest.json")
    with open(path, encoding="utf-8") as f:
        man = json.load(f)
    man["kept"] = True
    with open(path, "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1)
    print(f"kept {args.dir}")


def cmd_prune(args):
    root = undo_root()
    cutoff = time.time() - args.days * 86400
    for name in sorted(os.listdir(root)) if os.path.isdir(root) else []:
        d = os.path.join(root, name)
        man_path = os.path.join(d, "manifest.json")
        if not os.path.isfile(man_path):
            continue
        with open(man_path, encoding="utf-8") as f:
            man = json.load(f)
        if man.get("kept") and os.path.getmtime(man_path) < cutoff:
            shutil.rmtree(d)
            print(f"pruned {d}")


def main(argv=None):
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="action", required=True)
    s = sub.add_parser("save")
    s.add_argument("--slug", required=True)
    s.add_argument("paths", nargs="+")
    for name in ("verify", "restore", "keep"):
        sub.add_parser(name).add_argument("dir")
    pr = sub.add_parser("prune")
    pr.add_argument("--days", type=int, default=14)
    args = p.parse_args(argv)
    {"save": cmd_save, "verify": cmd_verify, "restore": cmd_restore,
     "keep": cmd_keep, "prune": cmd_prune}[args.action](args)


if __name__ == "__main__":
    main()
