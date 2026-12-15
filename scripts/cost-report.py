#!/usr/bin/env python3
"""Token plan E3: before/after cost report from a hive's cost-ledger.jsonl.

Usage:
  python3 scripts/cost-report.py <hive-dir> [--since ISO_DATETIME]

Without --since it prints one table for the whole ledger. With --since it prints "before" (rows older than the
cut) and "after" (rows from the cut) side by side, per agent.

A row's usd and token counts are RUNNING TOTALS for its agent (src/main/costLifetime.ts), so rows are never summed:
a turn's cost is the rise since that agent's previous row, a drop is a counter reset (app restart) where the new
total is all new spend, and a repeated sample adds nothing. Same rule as src/shared/costReport.ts.
"""
import collections
import datetime
import json
import sys


def load(path):
    rows = []
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except ValueError:
                pass  # a torn last line
    return rows


FIELDS = ("usd", "work", "cache_read")


def turns(rows):
    """Running totals to per-turn rises, oldest first, over the whole ledger."""
    prev = {}
    out = []
    for r in sorted(rows, key=lambda r: r.get("ts", 0)):
        agent = r.get("agent_id", "?")
        cur = {"usd": r.get("usd") or 0.0,
               "work": (r.get("input") or 0) + (r.get("output") or 0) + (r.get("cache_creation") or 0),
               "cache_read": r.get("cache_read") or 0}
        p = prev.get(agent)
        prev[agent] = cur
        reset = p is None or cur["usd"] < p["usd"] - 1e-9
        d = {k: (cur[k] if reset or cur[k] < p[k] else cur[k] - p[k]) for k in FIELDS}
        if d["usd"] <= 1e-9:
            continue  # a repeated sample
        d["agent"] = agent
        d["ts"] = r.get("ts", 0)
        out.append(d)
    return out


def summarise(ts):
    per = collections.defaultdict(lambda: {"turns": 0, "usd": 0.0, "work": 0, "cache_read": 0})
    for t in ts:
        a = per[t["agent"]]
        a["turns"] += 1
        for k in FIELDS:
            a[k] += t[k]
    return per


def show(title, per):
    total = sum(a["usd"] for a in per.values())
    turns = sum(a["turns"] for a in per.values())
    print(f"\n{title}: ${total:.2f} over {turns} turns")
    for agent, a in sorted(per.items(), key=lambda kv: -kv[1]["usd"])[:8]:
        share = a["usd"] / total if total else 0
        avg = a["cache_read"] / a["turns"] / 1000 if a["turns"] else 0
        print(f"  {agent:38s} ${a['usd']:7.2f} {share:5.0%}  {a['turns']:4d} turns  avg cache read {avg:6.0f}K")


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    ts = turns(load(argv[1].rstrip("/") + "/cost-ledger.jsonl"))
    if "--since" in argv:
        cut = datetime.datetime.fromisoformat(argv[argv.index("--since") + 1]).timestamp() * 1000
        show("before", summarise([t for t in ts if t["ts"] < cut]))
        show("after", summarise([t for t in ts if t["ts"] >= cut]))
    else:
        show("all", summarise(ts))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
