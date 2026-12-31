#!/usr/bin/env python3
"""Read and update .taskmaster/tasks/tasks.json without loading it into chat.

  go_tasks.py next [--n N]          runnable tasks: pending, every dependency done
  go_tasks.py show ID [--full]      one task; trimmed for chat, --full (whole text) for a brief
  go_tasks.py summary               counts by status
  go_tasks.py set ID STATUS         change one task's status (atomic write)
  go_tasks.py prio ID PRIORITY      change one task's priority (high, medium, low)
  go_tasks.py add --title T --desc D [--verify CMD] [--deps 1,2] [--priority P] [--parent ID]
                                    --parent makes ID wait on the new task (used when splitting)

Run from the repo root, or pass --repo PATH. Standard library only.
"""
import argparse
import json
import os
import sys
import tempfile
from datetime import datetime, timezone

STATUSES = {"pending", "in-progress", "done", "review", "deferred", "cancelled", "blocked"}
FINISHED = {"done", "cancelled"}
PRIORITY = {"high": 0, "medium": 1, "low": 2}


def paths(repo):
    tm = os.path.join(repo, ".taskmaster")
    return os.path.join(tm, "tasks", "tasks.json"), os.path.join(tm, "state.json")


def load(repo):
    tasks_path, state_path = paths(repo)
    if not os.path.exists(tasks_path):
        sys.exit(f"no task file: {tasks_path}")
    with open(tasks_path, encoding="utf-8") as f:
        data = json.load(f)
    tag = "master"
    if os.path.exists(state_path):
        with open(state_path, encoding="utf-8") as f:
            tag = json.load(f).get("currentTag") or tag
    if tag not in data:
        data[tag] = {"tasks": [], "metadata": {}}
    return tasks_path, data, tag


def save(tasks_path, data):
    d = os.path.dirname(tasks_path)
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".tasks-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, tasks_path)


def sort_key(t):
    try:
        num = float(str(t["id"]))
    except ValueError:
        num = float("inf")
    return (PRIORITY.get(t.get("priority", "medium"), 1), num)


def runnable(tasks):
    status = {str(t["id"]): t.get("status", "pending") for t in tasks}
    out = []
    for t in tasks:
        if t.get("status", "pending") != "pending":
            continue
        deps = [str(x) for x in t.get("dependencies", [])]
        if all(status.get(x) in FINISHED for x in deps):
            out.append(t)
    return sorted(out, key=sort_key)


def find(tasks, tid):
    for t in tasks:
        if str(t["id"]) == str(tid):
            return t
    sys.exit(f"no task with id {tid}")


def clip(text, n):
    text = " ".join(str(text or "").split())
    return text if len(text) <= n else text[: n - 3] + "..."


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--repo", default=".")
    sub = p.add_subparsers(dest="action", required=True)
    n = sub.add_parser("next")
    n.add_argument("--n", type=int, default=3)
    s = sub.add_parser("show")
    s.add_argument("id")
    s.add_argument("--full", action="store_true")
    sub.add_parser("summary")
    st = sub.add_parser("set")
    st.add_argument("id")
    st.add_argument("status", choices=sorted(STATUSES))
    pr = sub.add_parser("prio")
    pr.add_argument("id")
    pr.add_argument("priority", choices=sorted(PRIORITY))
    a = sub.add_parser("add")
    a.add_argument("--title", required=True)
    a.add_argument("--desc", required=True)
    a.add_argument("--verify", default="")
    a.add_argument("--deps", default="")
    a.add_argument("--priority", default="medium", choices=sorted(PRIORITY))
    a.add_argument("--parent", default="")
    args = p.parse_args(argv)

    tasks_path, data, tag = load(os.path.abspath(args.repo))
    tasks = data[tag]["tasks"]

    if args.action == "next":
        for t in runnable(tasks)[: args.n]:
            deps = ",".join(str(x) for x in t.get("dependencies", [])) or "-"
            print(f"{t['id']}\t{t.get('priority', 'medium')}\tdeps:{deps}\t{clip(t.get('title'), 90)}")
    elif args.action == "show":
        t = find(tasks, args.id)
        if args.full:
            print(json.dumps(t, indent=2, ensure_ascii=False))
            return
        print(f"id: {t['id']}\nstatus: {t.get('status')}\npriority: {t.get('priority')}")
        print(f"dependencies: {t.get('dependencies', [])}\ntitle: {t.get('title')}")
        print(f"description: {clip(t.get('description'), 600)}")
        print(f"details: {clip(t.get('details'), 2000)}")
        print(f"testStrategy: {clip(t.get('testStrategy'), 600)}")
        for sub_t in t.get("subtasks", []):
            print(f"subtask {t['id']}.{sub_t.get('id')} [{sub_t.get('status')}]: {clip(sub_t.get('title'), 120)}")
    elif args.action == "summary":
        counts = {}
        for t in tasks:
            counts[t.get("status", "pending")] = counts.get(t.get("status", "pending"), 0) + 1
        print(" ".join(f"{k}:{v}" for k, v in sorted(counts.items())) or "empty", f"runnable:{len(runnable(tasks))}")
    elif args.action == "set":
        t = find(tasks, args.id)
        t["status"] = args.status
        t["updatedAt"] = datetime.now(timezone.utc).isoformat()
        save(tasks_path, data)
        print(f"{t['id']} -> {args.status}")
    elif args.action == "prio":
        t = find(tasks, args.id)
        t["priority"] = args.priority
        t["updatedAt"] = datetime.now(timezone.utc).isoformat()
        save(tasks_path, data)
        print(f"{t['id']} priority -> {args.priority}")
    elif args.action == "add":
        ids = [int(t["id"]) for t in tasks if str(t["id"]).isdigit()]
        new_id = max(ids, default=0) + 1
        deps = [int(x) if x.strip().isdigit() else x.strip() for x in args.deps.split(",") if x.strip()]
        for d in deps:
            find(tasks, d)
        parent = find(tasks, args.parent) if args.parent else None
        tasks.append({
            "id": new_id, "title": args.title, "description": args.desc, "details": "",
            "testStrategy": args.verify, "priority": args.priority, "dependencies": deps,
            "status": "pending", "subtasks": [],
            "updatedAt": datetime.now(timezone.utc).isoformat(),
        })
        if parent is not None:
            parent.setdefault("dependencies", []).append(new_id)
        save(tasks_path, data)
        print(new_id)


if __name__ == "__main__":
    main()
