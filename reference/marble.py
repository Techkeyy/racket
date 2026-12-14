"""Independent reference for Racket's marble physics. See SPEC.md.

Integers only. `div` truncates toward zero, as Go, Gno and JavaScript's
Math.trunc do; Python's // floors, so it must never be used on signed values.
"""
S = 1024
W, H, R = 100 * S, 75 * S, 3 * S
G, VMAX, MAX_STEPS, SAMPLE = 14, 2000, 900, 5
BOUNCE = {0: 14, 1: 18}  # wood, spring (tenths)


def div(a, b):
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def simulate(start, planks):
    """Return dict: ok, reason, exit, steps, samples, hits (step, plank, impact)."""
    x, y, vx, vy = start
    segs = [(a * S, b * S, c * S, d * S, k) for a, b, c, d, k in planks]
    touched = [False] * len(segs)
    resting = [False] * len(segs)
    samples, hits = [(x, y)], []

    def result(reason, steps):
        return dict(ok=reason == "", reason=reason, exit=[x, y - H, vx, vy],
                    steps=steps, samples=samples, hits=hits)

    for step in range(1, MAX_STEPS + 1):
        vy += G
        vx, vy = clamp(vx, -VMAX, VMAX), clamp(vy, -VMAX, VMAX)
        x += vx
        y += vy
        if x < R:
            x = R
            if vx < 0:
                vx = div(-vx * 4, 10)
        elif x > W - R:
            x = W - R
            if vx > 0:
                vx = div(-vx * 4, 10)
        for i, (ax, ay, bx, by, kind) in enumerate(segs):
            ex, ey = bx - ax, by - ay
            length2 = ex * ex + ey * ey
            t = clamp((x - ax) * ex + (y - ay) * ey, 0, length2)
            px = ax + div(ex * div(t, S), div(length2, S))
            py = ay + div(ey * div(t, S), div(length2, S))
            dx, dy = x - px, y - py
            d2 = dx * dx + dy * dy
            if d2 >= R * R or d2 == 0:
                resting[i] = False
                continue
            d = R
            for _ in range(5):
                d = div(d + div(d2, d), 2)
            if d == 0:
                d = 1
            nx, ny = div(dx * S, d), div(dy * S, d)
            x, y = px + div(nx * R, S), py + div(ny * R, S)
            vn = div(vx * nx + vy * ny, S)
            if vn < 0:
                if not resting[i]:
                    hits.append([step, i, -vn])
                vx -= div(div(vn * nx, S) * BOUNCE[kind], 10)
                vy -= div(div(vn * ny, S) * BOUNCE[kind], 10)
            touched[i] = resting[i] = True
        if y < 0:
            return result("escaped", step)
        if step % SAMPLE == 0:
            samples.append((x, y))
        if y > H:
            samples.append((x, y))
            for i, hit in enumerate(touched):
                if not hit:
                    return result("missed plank %d" % (i + 1), step)
            return result("", step)
    return result("stuck", MAX_STEPS)


def checksum(samples):
    h = 0
    for x, y in samples:
        h = (h * 31 + x * 7 + y) % 1000003  # x, y are never negative here
    return h
