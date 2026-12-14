"""Write testdata/vectors.json: the cases every implementation must reproduce."""
import json, random, pathlib
from marble import S, R, simulate, checksum

random.seed(20261214)
ROOT = [50 * S, 0, 0, 0]


def plank():
    x, y, l = random.randint(0, 80), random.randint(12, 66), random.randint(12, 40)
    return [x, y, min(100, x + l), max(10, min(68, y + random.choice([-1, 1]) * random.randint(2, 16))), int(random.random() < .25)]


def solve(start, n):
    while True:
        p = [plank() for _ in range(n)]
        r = simulate(start, p)
        if r["ok"]:
            return p, r


cases = []
def add(start, planks, r):
    cases.append(dict(start=start, planks=planks, ok=r["ok"], reason=r["reason"], exit=r["exit"],
                      steps=r["steps"], checksum=checksum(r["samples"]), hits=len(r["hits"])))

start = ROOT
for i in range(40):  # one long run: errors would compound down it
    p, r = solve(start, random.choice([3, 3, 4, 4, 5]))
    add(start, p, r)
    start = r["exit"]
seen = {}
while len(cases) < 160:  # arbitrary rooms, mostly refused
    s = [random.randint(R, 97 * S), random.randint(0, 2000), random.randint(-1500, 1500), random.randint(0, 2000)]
    p = [plank() for _ in range(random.randint(3, 8))]
    r = simulate(s, p)
    key = r["reason"].split()[0] if r["reason"] else "ok"
    if seen.get(key, 0) < 40:
        seen[key] = seen.get(key, 0) + 1
        add(s, p, r)
print(seen)
out = pathlib.Path(__file__).parent.parent / "testdata/vectors.json"
out.write_text("[\n" + ",\n".join(json.dumps(c, separators=(",", ":")) for c in cases) + "\n]\n")
print(len(cases), "cases")
