#!/usr/bin/env python3
"""Self-test for go_tasks.py and undo_snapshot.py. Exit 0 means every check passed."""
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))


def run(script, *args, env=None, cwd=None):
    return subprocess.run([sys.executable, os.path.join(HERE, script), *args],
                          capture_output=True, text=True, env=env, cwd=cwd)


def check(cond, label):
    print(("PASS " if cond else "FAIL ") + label)
    if not cond:
        sys.exit(1)


def test_tasks(tmp):
    repo = os.path.join(tmp, "repo")
    os.makedirs(os.path.join(repo, ".taskmaster", "tasks"))
    tasks = [
        {"id": 1, "title": "done one", "status": "done", "dependencies": [], "priority": "high"},
        {"id": 2, "title": "ready low", "status": "pending", "dependencies": [1], "priority": "low"},
        {"id": 3, "title": "waits on 2", "status": "pending", "dependencies": [2], "priority": "high"},
        {"id": 4, "title": "ready high", "status": "pending", "dependencies": [], "priority": "high"},
    ]
    with open(os.path.join(repo, ".taskmaster", "tasks", "tasks.json"), "w") as f:
        json.dump({"master": {"tasks": tasks, "metadata": {"keep": "me"}}}, f)
    out = run("go_tasks.py", "--repo", repo, "next").stdout.split("\n")
    check(out[0].startswith("4\t") and out[1].startswith("2\t") and "waits on 2" not in "".join(out),
          "next lists ready tasks, high priority first, skips unmet dependencies")
    check(run("go_tasks.py", "--repo", repo, "set", "2", "done").returncode == 0, "set status")
    check(run("go_tasks.py", "--repo", repo, "next").stdout.startswith("3\t"), "dependency met unlocks task 3, sorted by id within priority")
    new_id = run("go_tasks.py", "--repo", repo, "add", "--title", "t", "--desc", "d", "--deps", "4").stdout.strip()
    check(new_id == "5", "add gives the next id")
    with open(os.path.join(repo, ".taskmaster", "tasks", "tasks.json")) as f:
        check(json.load(f)["master"]["metadata"] == {"keep": "me"}, "other keys survive a write")
    check(run("go_tasks.py", "--repo", repo, "add", "--title", "t", "--desc", "d", "--deps", "99").returncode != 0,
          "add refuses an unknown dependency")
    child = run("go_tasks.py", "--repo", repo, "add", "--title", "c", "--desc", "d", "--parent", "4").stdout.strip()
    check(child not in ("", "5") and child.isdigit(), "add with parent gives a new id")
    check(not run("go_tasks.py", "--repo", repo, "next", "--n", "9").stdout.startswith("4\t") and
          "\t" in run("go_tasks.py", "--repo", repo, "next").stdout, "parent waits on its new child")
    run("go_tasks.py", "--repo", repo, "prio", "3", "low")
    check(run("go_tasks.py", "--repo", repo, "next", "--n", "9").stdout.splitlines()[-1].startswith("3\t"),
          "prio moves a task down the order")
    full = run("go_tasks.py", "--repo", repo, "show", "4", "--full").stdout
    check(json.loads(full)["dependencies"] == [int(child)], "show --full prints the whole task as JSON")


def test_undo(tmp):
    env = dict(os.environ, SPL_GO_UNDO_ROOT=os.path.join(tmp, "undo"))
    target = os.path.join(tmp, "data")
    os.makedirs(os.path.join(target, "sub"))
    with open(os.path.join(target, "a.txt"), "w") as f:
        f.write("alpha\n")
    with open(os.path.join(target, "sub", "b.bin"), "wb") as f:
        f.write(os.urandom(4096))
    os.chmod(os.path.join(target, "a.txt"), 0o640)
    if os.name == "posix":
        os.chmod(os.path.join(target, "sub"), 0o2775)
    before = run("undo_snapshot.py", "save", "--slug", "t", target, env=env)
    check(before.returncode == 0 and "PROVEN" in before.stdout, "save proves the backup by scratch restore")
    undo_dir = [l.split("=", 1)[1] for l in before.stdout.splitlines() if l.startswith("UNDO_DIR=")][0]
    shutil.rmtree(target)
    after = run("undo_snapshot.py", "restore", undo_dir, env=env)
    check(after.returncode == 0 and os.path.exists(os.path.join(target, "sub", "b.bin")), "restore puts files back")
    if os.name == "posix":
        check(oct(os.stat(os.path.join(target, "a.txt")).st_mode & 0o777) == "0o640", "restore keeps file mode")
        check(oct(os.stat(os.path.join(target, "sub")).st_mode & 0o7777) == "0o2775", "restore keeps setgid and group write")
    with open(os.path.join(target, "a.txt"), "w") as f:
        f.write("changed\n")
    again = run("undo_snapshot.py", "restore", undo_dir, env=env)
    with open(os.path.join(target, "a.txt")) as f:
        check(again.returncode == 0 and f.read() == "alpha\n", "restore over a changed copy moves it aside")
    check(any(n.startswith("pre-restore-") for n in os.listdir(undo_dir)), "changed copy kept in pre-restore folder")
    run("undo_snapshot.py", "restore", undo_dir, env=env)
    check(sum(n.startswith("pre-restore-") for n in os.listdir(undo_dir)) == 2, "each restore gets its own pre-restore folder")
    bad = undo_dir + "-damaged"
    shutil.copytree(undo_dir, bad)
    with open(os.path.join(bad, "backup.tar"), "r+b") as f:
        f.seek(1024)
        f.write(b"X" * 64)
    check(run("undo_snapshot.py", "verify", bad, env=env).returncode != 0, "verify catches a damaged backup")
    holder = run("undo_snapshot.py", "save", "--slug", "t", tmp, env=env)
    check(holder.returncode == 2 and "holds the undo folder" in holder.stderr, "refuses a target holding the undo folder")
    check(run("undo_snapshot.py", "save", "--slug", "t", os.path.join(tmp, "nope"), env=env).returncode == 2,
          "refuses a missing target")
    if os.path.ismount("/proc"):
        check(run("undo_snapshot.py", "save", "--slug", "t", "/proc", env=env).returncode == 2, "refuses a mount point")
    if hasattr(os, "mkfifo"):
        fifo_dir = os.path.join(tmp, "fifo")
        os.makedirs(fifo_dir)
        os.mkfifo(os.path.join(fifo_dir, "p"))
        check(run("undo_snapshot.py", "save", "--slug", "t", fifo_dir, env=env).returncode == 2, "refuses a special file")
    check(run("undo_snapshot.py", "save", "--slug", "t", HERE, env=env).returncode == 2, "refuses a target holding the helper")
    run("undo_snapshot.py", "keep", undo_dir, env=env)
    run("undo_snapshot.py", "restore", undo_dir, env=env)
    check(run("undo_snapshot.py", "prune", "--days", "0", env=env).stdout == "", "a restore clears kept, so prune leaves it")
    run("undo_snapshot.py", "keep", undo_dir, env=env)
    check("pruned" in run("undo_snapshot.py", "prune", "--days", "0", env=env).stdout, "prune removes kept backups")


def main():
    tmp = tempfile.mkdtemp(prefix="spl-go-test-")
    try:
        test_tasks(tmp)
        test_undo(tmp)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("ALL PASS")


if __name__ == "__main__":
    main()
