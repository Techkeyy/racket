# Racket: specification

One endless marble run on Gno.land. Strangers build it one room at a time. The chain rolls the marble through every room and refuses the ones that don't work. Every plank plays a note, so the run makes a racket.

## Physics

`reference/marble.py` is the definition. `testdata/vectors.json` holds 160 cases with exact expected results. Gno, JavaScript and Python must agree on every field of every case. All values are integers; division truncates toward zero.

- 1024 = one unit. A room is 100 wide, 75 tall. The marble has radius 3. y grows downward.
- The marble enters with the exact state (x, y, vx, vy) it left the parent room with. `exit y = y - 75 units`.
- Walls are at x = 0 and x = 100. There is no ceiling or floor.
- JavaScript uses plain Numbers with `Math.trunc`. All intermediates stay below 2^53.

## Room rules (enforced in the realm)

1. 3 to 8 planks. Each is `x1,y1,x2,y2,k` with whole numbers, x in 0..100, y in 10..68, length 8 to 60 units (compare squared length), k = 0 wood or 1 spring.
2. The marble must leave through the bottom within 900 steps. Otherwise `stuck`.
3. It must not leave through the top. Otherwise `escaped`.
4. Every plank must be touched. Otherwise `missed plank N` (N counts from 1).

Wire format of planks: `12,20,60,30,0;40,50,80,44,1`. One canonical form: no spaces, no leading zeros or plus signs, no trailing `;`.

## Realm

- Room 0 is the drop: no planks, no builder, exit state x = 50 units, y = 0, vx = vy = 0. Created in `init`.
- `Build(cur realm, parent int, planks string) int`: refuses attached coins, parses, simulates, stores, emits an event, returns the new id. Panics with a short human sentence when refused. Callable by user accounts only. Holds no coins and has no admin: nobody, including the deployer, can change or remove a room.
- Anyone may build under any existing room, so a nasty room can never block the run.
- `depth = parent.depth + 1`. `score = parent.score + 1` if the builder differs from the parent's builder, otherwise `parent.score`. Room 0 has score 0.
- **Main run:** the new room becomes the tip if `parent == tip` or `score > tip.score`. O(1). Extending the tip always advances it; a branch takes over only when more hands have been passed the marble.
- `Check(parent int, planks string) string`: read-only. Returns `ok` or the reason.
- `Run(tip, limit int) string`: the path from `tip` upward (tip -1 = main tip), newest first, at most `limit` rooms (cap 50). One line per room:
  `id|parent|depth|score|builder|x,y,vx,vy|steps|planks|children` where `x,y,vx,vy` is the exit state and `children` is a comma list of ids.
- `Stats() string`: `rooms|tip|builders`.
- `Render(path)`: `""` shows the main run's last 4 rooms, under a link to the web builder, with the marble rolling (animated SVG), counts, builders with links, how to build, and link to the web builder. `room/<id>` shows one room, its builder, its parent, its children, and the run ending there. Unknown paths give a helpful message, never a panic.
- The SVG path for a room is computed once in `Build` and stored compactly: one point every 5 steps plus the exit, as relative `l` segments in tenths of a unit, so rooms concatenate. Playback uses `<animateMotion calcMode="linear">`, one equal time slice per point.

## Claims we make, and what makes them true

| Claim | Enforced by |
|---|---|
| The chain checks every room | `Build` simulates before it stores |
| What you preview is what the chain computes | same integer steps, frozen parent state, 160 shared vectors in CI |
| Nobody can change a finished room, not even us | no function mutates a stored room except its child list |
| A nasty room can't end the run | any room can be a parent |

Limits to disclose: the rules prove a room works, not that it is good. One person with many wallets can raise a branch's score. No money follows from it.
