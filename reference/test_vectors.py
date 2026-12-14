"""Recompute every case in testdata/vectors.json with marble.py. Exit 1 on any difference."""
import json
import pathlib
import sys

from marble import checksum, simulate

VECTORS = pathlib.Path(__file__).resolve().parent.parent / "testdata" / "vectors.json"
FIELDS = ("ok", "reason", "exit", "steps", "checksum", "hits")


def check(case):
    r = simulate(case["start"], case["planks"])
    got = {
        "ok": r["ok"],
        "reason": r["reason"],
        "exit": r["exit"],
        "steps": r["steps"],
        "checksum": checksum(r["samples"]),
        "hits": len(r["hits"]),
    }
    return {k: (case[k], got[k]) for k in FIELDS if case[k] != got[k]}


def main():
    cases = json.loads(VECTORS.read_text(encoding="utf-8"))
    bad = 0
    for i, case in enumerate(cases):
        diff = check(case)
        if diff:
            bad += 1
            print(f"case {i}: " + ", ".join(f"{k} expected {e!r} got {g!r}" for k, (e, g) in diff.items()))
    print(f"{len(cases) - bad}/{len(cases)} cases match")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
