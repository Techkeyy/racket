"""Recompute every case in testdata/vectors.json and bells.json with marble.py. Exit 1 on any difference."""
import json
import pathlib
import sys

from marble import bells_for, checksum, simulate

VECTORS = pathlib.Path(__file__).resolve().parent.parent / "testdata" / "vectors.json"
FIELDS = ("ok", "reason", "exit", "steps", "checksum", "hits", "rings")


def check(case):
    r = simulate(case["start"], case["ramps"], case["bells"])
    got = {
        "ok": r["ok"],
        "reason": r["reason"],
        "exit": r["exit"],
        "steps": r["steps"],
        "checksum": checksum(r["samples"]),
        "hits": len(r["hits"]),
        "rings": r["rings"],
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
    layouts = json.loads((VECTORS.parent / "bells.json").read_text(encoding="utf-8"))
    wrong = [l for l in layouts if bells_for(l["parent"], l["layout"]) != l["bells"]]
    print(f"{len(layouts) - len(wrong)}/{len(layouts)} bell layouts match")
    return 1 if bad or wrong else 0


if __name__ == "__main__":
    sys.exit(main())
