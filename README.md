# Racket

**An endless marble run that strangers build together, one room at a time. The blockchain is the referee.**

**[Play it](https://racket-run.vercel.app)** · **[Watch the two-minute film](https://youtu.be/qGuO3aNuTI4)** · **[Play with demo rooms](https://racket-run.vercel.app/?demo=1)** · **[The contract, live on Gno.land mainnet](https://gno.land/r/g1xl2gp6v82f6a3hsgeghtlqnj0hl7jlmy6dugkp/racket/v1)** · [Rules and physics](SPEC.md)

![The preview that greets a new player: a hand draws two ramps, each one rings another bell, and swapping wood for a spring rings the third](docs/play.gif)

A marble falls through a tower of rooms. Each room has three bells and was built by somebody. You add the next one: draw up to six ramps, steer the marble into all three bells, and sign.

[Gno.land](https://gno.land) then rolls the marble through your room itself. Miss a bell or trap the marble and the room is refused. Ring all three and it joins the tower under your address, and nobody can change or remove it. Not even me.

> *"Can a game let anyone add a level, with no moderators, and still never break?"*

You need no wallet to play, only to add your room. Every bell rings and every ramp plays a note, so the tower makes a racket.

<sub>Built for the Gnome Tavern Hackathon 2026 on Gno.land.</sub>

## See it in two minutes

1. **[Open the door](https://racket-run.vercel.app/#room).** A five-step preview plays on the real board, then the room is yours to solve.
2. **[Try to fool the referee](https://racket-run.vercel.app/#referee).** Five sample rooms, four of them bad. Each click asks the live contract, which answers with its reason.
3. **[Open the contract's own page](https://gno.land/r/g1xl2gp6v82f6a3hsgeghtlqnj0hl7jlmy6dugkp/racket/v1).** It draws the tower with a rolling marble on gno.land, without my website.

| Step inside | Ring all three |
|---|---|
| ![A painted door, half open, with a sign that says Room 3, nobody's yet](docs/door.png) | ![A solved room: two ramps steer the marble through three bells and the lights are on](docs/room.png) |
| **The tower, read from the testnet** | **The live contract refusing a bad room** |
| ![Rooms 1 and 2 stacked, each in its own colour, with the marble rolling through](docs/tower.png) | ![Five sample rooms. One that skips a bell is stamped Refused, with the contract's answer: missed bell 1](docs/referee.png) |
| **The contract's own page on gno.land** | **On a phone** |
| ![The realm page on gno.land, showing the same two rooms as an animated picture](docs/gnoweb.png) | <img src="docs/phone.png" width="240" alt="The room on a phone: bells on top, the board, then the tools"> |

## Why this exists

In 2024 the webcomic xkcd let its readers build one giant marble machine. Its developer [wrote about it afterwards](https://chromakode.com/post/xkcd-machine): the servers never simulated the machines, so people watched each one and approved it by hand. His estimate for reviewing 10,000 tiles was 83.3 hours.

Racket replaces that queue with a rule. The contract runs the physics, so a room that does not work cannot get in.

```
  you draw ramps ──> your browser rolls the marble ──> you sign one transaction
                     same whole-number physics              │
                                                            v
                                             the contract rolls it again
                                              up to 900 steps, on chain
                                               │                     │
                                    3 bells, out the bottom     anything else
                                               v                     v
                                    stored for good, yours    refused, with the
                                    to share as a link        reason, nothing kept
```

## Why the chain has to do the physics

If a server ran the physics and the chain only stored the result, you would have to trust the server. Here the contract works it out.

- **Whole numbers only.** The physics has no fractions to round differently, so every validator, every browser and the test suite get the same path to the last digit. The dots you see while dragging are what the chain will compute.
- **Each room depends on the one above.** The marble enters with the exact position and speed it left the parent room with. The contract stores that state and starts the next room from it.
- **Nobody picks easy bells.** The parent room's number decides where the bells hang. You choose one of three layouts, so an awkward set never blocks you.
- **No admin.** The contract has no owner, holds no coins, and has no function that edits or deletes a room.

## How a room gets in

1. **Draw.** Drag to place wood or spring ramps. The path updates as you move, and the bells you reach light up the room.
2. **Check.** The page asks the contract's read-only `Check` before you sign, so a refused room costs nothing.
3. **Sign.** One call, `Build(parent, layout, ramps)`, through the [Adena](https://adena.app) wallet. Without Adena, the page links to gno.land's own form with your room filled in.
4. **Roll.** The contract parses the ramps, simulates the marble, and checks all three bells and the exit.
5. **Join.** The room is stored with its builder and an event is emitted. The page waits until it can read the room back from the chain before it says so.

Anyone can build under any room, so the tower can fork. The main run follows the branch that has passed the marble through the most hands.

## Ask the contract yourself

Every answer on the site comes from read-only calls that you can make too. With [gnokey](https://docs.gno.land):

```bash
gnokey query vm/qeval -remote https://rpc.gno.land:443 \
  -data 'gno.land/r/g1xl2gp6v82f6a3hsgeghtlqnj0hl7jlmy6dugkp/racket/v1.Check(0, 2, "26,27,40,38,0;49,52,67,48,0")'
# data: ("missed bell 1" string)
```

Change the last `0` to `1`, which turns the second ramp into a spring, and the answer is `ok`.

| Function | What it does |
|---|---|
| `Build(parent, layout, ramps)` | Checks a room and stores it. The only function that writes |
| `Check(parent, layout, ramps)` | `ok`, or the reason `Build` would refuse |
| `Bells(parent, layout)` | Where the three bells hang |
| `Run(from, limit)` | The rooms from one room upward, newest first |
| `Stats()` | Rooms, the end of the main run, builders |
| `Render(path)` | The page on gno.land, and one page per room at `:room/<id>` |

### Use the physics in your own realm

The marble is a separate package with no state, so any Gno realm can import it:

```go
import "gno.land/p/g1xl2gp6v82f6a3hsgeghtlqnj0hl7jlmy6dugkp/racket/marble/v1"

ramps, err := marble.ParseRamps("26,27,40,38,0;49,52,67,48,1")
res := marble.Simulate(marble.State{X: 50 * marble.Unit}, ramps, marble.Bells(0, 2))
// res.OK is true. res.Rings says when each bell rang: steps 113, 324 and 488 of 514.
```

## How I tried to break it

| Attempt | What happens | Checked by |
|---|---|---|
| Trap the marble, throw it out of the top, or skip a bell | Refused, with the reason | `TestRefusals` in [`racket_test.gno`](gno/r/racket/racket_test.gno) |
| Make the browser and the chain disagree | 160 shared cases, including a run of 40 solved rooms, and 129 bell layouts must match in Gno, JavaScript and Python | [`testdata`](testdata), in all three CI jobs |
| End the tower with a room nobody can follow | 490 extreme entries, up to top speed into a wall, can all be continued. 60 random ones were solved with real bells | [`deadends.test.js`](web/test/deadends.test.js) |
| Send malformed or oversized ramps | One strict spelling, everything else refused | `TestMalformedRamps` |
| Send coins along by mistake | Refused, because nothing could ever send them back | `TestCoinsAreRefused` |
| Call `Build` from another contract | Refused, only user accounts build | `TestOnlyUsersBuild` |
| Take over the main run with a side branch | Only a branch with more hands in it takes over | `TestTip` |

**The rule behind all of it: no room is stored unless the contract itself rolled the marble through it.**

### Known limits

- The rules prove that a room works, not that it is fun.
- One person with several wallets can raise a branch's score. No money follows from a score.
- Adding a room costs about half a GNOT, most of it a storage deposit. Playing and watching are free.
- Ramps are drawn with a mouse or a finger. The keyboard can move, select and delete them, but not draw a new one.
- gno.land pages can't play sound, so the bells are only heard on the website.
- The contract went live on Gno.land mainnet on 16 December 2026, so its tower is still short. The pictures above show the earlier testnet tower, which you can still [visit](https://racket-run.vercel.app/?net=onyx).

## What is where

| Path | Job |
|---|---|
| [`gno/p/marble`](gno/p/marble) | The physics, bells and ramp format, as an importable package |
| [`gno/r/racket`](gno/r/racket) | The contract: checks, stores, ranks and draws rooms |
| [`web/js/marble.js`](web/js/marble.js), [`bells.js`](web/js/bells.js) | The same physics and bells in the browser |
| [`web/js/builder.js`](web/js/builder.js) | The board where you draw ramps |
| [`web/js/room.js`](web/js/room.js), [`guide.js`](web/js/guide.js) | The full-screen room, its lights, and the preview |
| [`web/js/viewer.js`](web/js/viewer.js) | The tower, and a check that each room replays as the chain recorded it |
| [`web/js/chain.js`](web/js/chain.js), [`wallet.js`](web/js/wallet.js) | Reading the contract, and signing with Adena |
| [`reference`](reference), [`testdata`](testdata) | The Python definition of the physics, and the cases every version must match |
| [`scripts`](scripts) | A local page that deploys through Adena, so no key touches a terminal |

The web app is plain JavaScript with no dependencies and no build step.

## Run it yourself

You need [Node](https://nodejs.org) 22. This plays against demo rooms, with no wallet or chain:

```bash
git clone https://github.com/Techkeyy/racket && cd racket
node web/tools/serve.mjs          # then open http://127.0.0.1:8099/?demo=1
```

**The tests.** The contract tests also need the [Gno tools](https://docs.gno.land) v1.8.1 and a copy of the Gno source, which holds its standard library:

```bash
node --test "web/test/**/*.test.js"      # 178 tests
python3 reference/test_vectors.py        # 160 cases, 129 bell layouts

git clone --depth 1 --branch v1.8.1 https://github.com/gnolang/gno ~/gno
cd gno && GNOROOT=~/gno gno test ./...   # 13 tests
```

**A chain of your own.** Start a local node, then open `http://127.0.0.1:8099/?net=local`:

```bash
cd gno && GNOROOT=~/gno gnodev local -no-watch ./p/marble ./r/racket
```

**Your own copy on the testnet.** This opens a page at `http://127.0.0.1:8077` that puts both packages under your address and signs with your Adena wallet:

```bash
python3 scripts/deploy.py g1your...address
```

## License

[MIT](LICENSE). Fonts are under the [SIL Open Font License](web/fonts/LICENSES). The background music was generated with [ElevenLabs](https://elevenlabs.io).
