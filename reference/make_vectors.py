"""Write testdata/vectors.json and bells.json: the cases every implementation must reproduce.

testdata/run.json holds solved rooms from web/tools/solve-run.mjs; this file judges them.
"""
import json, random, pathlib
from marble import S, R, LAYOUTS, bells_for, simulate, checksum

random.seed(20261214)
ROOT = [50 * S, 0, 0, 0]


def ramp():
    x, y, l = random.randint(0, 80), random.randint(12, 66), random.randint(12, 40)
    return [x, y, min(100, x + l), max(10, min(68, y + random.choice([-1, 1]) * random.randint(2, 16))), int(random.random() < .25)]


cases = []
def add(start, bells, ramps, r):
    cases.append(dict(start=start, bells=bells, ramps=ramps, ok=r["ok"], reason=r["reason"], exit=r["exit"],
                      steps=r["steps"], checksum=checksum(r["samples"]), hits=len(r["hits"]), rings=r["rings"]))

data = pathlib.Path(__file__).parent.parent / "testdata"
start = ROOT
for parent, ramps in enumerate(json.loads((data / "run.json").read_text())):  # one long run, room parent+1 under room parent, with its real bells
    bells = bells_for(parent, parent % LAYOUTS)
    r = simulate(start, ramps, bells)
    assert r["ok"], (parent, r["reason"])
    add(start, bells, ramps, r)
    start = r["exit"]
seen = {}
while len(cases) < 160:  # arbitrary rooms, refused in every way there is
    s = [random.randint(R, 97 * S), random.randint(0, 2000), random.randint(-1500, 1500), random.randint(0, 2000)]
    bells = bells_for(random.randrange(10 ** 6), random.randrange(LAYOUTS))
    ramps = [ramp() for _ in range(random.randint(1, 6))]
    r = simulate(s, ramps, bells)
    key = r["reason"].split()[0] if r["reason"] else "ok"
    if key != "ok" and seen.get(key, 0) < 40:
        seen[key] = seen.get(key, 0) + 1
        add(s, bells, ramps, r)
print(seen)
layouts = [dict(parent=p, layout=l, bells=bells_for(p, l)) for p in [*range(40), 999, 123456, 2000000000] for l in range(LAYOUTS)]
dump = lambda c: json.dumps(c, separators=(",", ":"))
(data / "vectors.json").write_text("[\n" + ",\n".join(map(dump, cases)) + "\n]\n", newline="\n")
(data / "bells.json").write_text("[\n" + ",\n".join(map(dump, layouts)) + "\n]\n", newline="\n")
print(len(cases), "cases,", len(layouts), "bell layouts")
