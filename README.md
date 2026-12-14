# Racket

**An endless marble run that strangers build together. The blockchain is the referee.**

**[Open the run](https://racket-run.vercel.app)** · **[Try the builder with demo data, no wallet](https://racket-run.vercel.app/?demo=1)** · [Rules and physics](SPEC.md) · [![ci](https://github.com/Techkeyy/racket/actions/workflows/ci.yml/badge.svg)](https://github.com/Techkeyy/racket/actions/workflows/ci.yml)

A marble rolls down through rooms, each built by a different person. Every room has three bells. You add the next one: draw up to 6 ramps that steer the marble into all three, watch the path change as you drag, and sign. [Gno.land](https://gno.land) then rolls the marble through your room itself. If it gets stuck or misses a bell, the room is refused. If it works, it joins the run with your address on it, and nobody can ever change it.

Every bell rings and every ramp plays a note, so the run makes a racket.

![A solved room in the builder: two ramps steer the marble through three bells, with its path drawn as dots](docs/builder.png)

<sub>Built for the Gnome Tavern Hackathon on Gno.land. The picture shows demo data.</sub>

## Why a chain

In 2024 the webcomic xkcd let its readers build one giant marble machine. Its developer [wrote afterwards](https://chromakode.com/post/xkcd-machine) that the server did not simulate the machines, so people had to watch and approve them. He estimated that 10,000 tiles would take about 83 hours to review.

Racket replaces that review queue with a rule. The marble uses whole-number physics, so the chain, your browser and the test suite all compute exactly the same path, down to the last digit. The chain can check every room on its own, with nobody in charge, including us.

## How a room gets in

1. **You build.** The marble drops in exactly as it left the room above: same place, same speed. The bells hang where the parent room's number puts them, so nobody can pick easy ones.
2. **Your browser previews.** It runs the same physics as the chain and tells you what is missing in plain words.
3. **You sign** one transaction, `Build(parent, layout, ramps)`. The layout picks one of three sets of bells, so one awkward set never blocks you.
4. **The chain simulates** up to 900 steps and checks that the marble rang all three bells and left through the bottom.
5. **The room is stored** with its builder, or refused with the reason. A refused room stores nothing.

Anyone can build under any room, so the run can fork. The main run follows the branch that has passed the marble through the most hands.

## How we tried to break it

| Attempt | What happens | Checked by |
|---|---|---|
| A room where the marble gets stuck, flies out of the top or misses a bell | Refused, with the reason | `racket_test.gno`, `TestRefusals` |
| Browser and chain disagree about a path or a bell | 160 shared cases, including a 40-room run, and 129 bell layouts must match in Gno, JavaScript and Python | [`testdata`](testdata), all three CI jobs |
| A nasty room that leaves the marble somewhere hopeless | 490 extreme entries, up to top speed into a wall, could all be continued, and 60 random ones could be solved with real bells | `web/test/deadends.test.js` |
| Malformed or huge ramp lists | One strict spelling, refused otherwise | `TestMalformedRamps` |
| Coins sent along by mistake | Refused, because nothing could ever send them back | `TestCoinsAreRefused` |
| Another contract calling `Build` for someone | Refused, only people build | `TestOnlyUsersBuild` |
| Changing or deleting someone's room | No function does it, and there is no admin | [`racket.gno`](gno/r/racket/racket.gno) |

**Known limits.** The rules prove that a room works, not that it is fun. One person with many wallets can raise a branch's score, though no money follows from it. Building needs a wallet and about half a GNOT per room, most of it a storage deposit. Watching needs only a browser.

## What is where

| Path | Job |
|---|---|
| [`gno/p/marble`](gno/p/marble) | The physics, as a reusable on-chain package |
| [`gno/r/racket`](gno/r/racket) | The run: checks, stores and draws rooms, as an animated picture on gno.land |
| [`web`](web) | The viewer, sound and room builder, plain JavaScript with no build step |
| [`reference`](reference) | The Python definition of the physics, which made the shared test cases |
| [`scripts`](scripts) | A local page for deploying with a browser wallet, so no key touches a terminal |

## Run it yourself

The web app, with demo data:

```bash
git clone https://github.com/Techkeyy/racket && cd racket/web
python3 -m http.server 8099     # then open http://127.0.0.1:8099/?demo=1
```

The tests (Node 22, Python 3, and the [Gno tools](https://docs.gno.land) v1.8.1):

```bash
node --test "web/test/**/*.test.js"
python3 reference/test_vectors.py

git clone --depth 1 --branch v1.8.1 https://github.com/gnolang/gno ~/gno
cd gno && GNOROOT=~/gno gno test ./...
```

## License

[MIT](LICENSE)
