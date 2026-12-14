package racket

import (
	"chain"
	"encoding/base64"
	"strings"
	"testing"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"

	"gno.land/p/g1xl2gp6v82f6a3hsgeghtlqnj0hl7jlmy6dugkp/racket/marble/v1"
)

var (
	alice = testutils.TestAddress("alice")
	bob   = testutils.TestAddress("bob")
)

// plan[i] works under room i with layout i%3, as the first rooms of the long
// run in testdata/vectors.json: plan[0] under the drop, plan[i] under plan[i-1].
var plan = []string{
	"49,41,73,37,1;24,25,41,33,0",
	"15,30,26,18,1;69,48,100,45,0;37,38,56,37,0",
	"47,30,55,30,0;34,56,60,48,0;6,22,17,25,0;7,58,20,67,1",
	"53,41,75,30,1;19,51,48,44,0;9,47,18,47,0;20,35,22,47,1;50,59,59,43,0",
	"88,48,99,62,0;45,51,70,43,0;9,47,19,44,1;65,61,98,57,0;52,51,79,50,0;12,35,30,44,1",
	"9,53,34,67,1;51,33,82,17,0",
	"70,15,90,21,1;22,54,49,60,1;61,19,99,36,0",
	"28,21,63,29,0;11,11,24,19,0;68,49,99,38,1;27,29,34,40,0",
	"70,47,89,60,1;29,62,46,58,1;74,30,96,20,1;31,31,44,36,0;11,15,28,18,0",
	"37,42,66,63,0;84,29,95,17,1;31,62,59,51,1;0,48,15,46,0;4,31,28,38,1;7,48,39,49,0",
	"88,63,97,49,0;69,40,93,31,0",
	"2,40,28,50,1;53,61,84,64,1;41,33,70,48,1",
}

// onFour works with layout 0 under a room 4 that repeats room 2.
const onFour = "4,65,27,64,1;38,25,48,32,0;49,29,60,28,0;68,55,88,40,1;3,25,12,14,1;83,44,95,39,0"

// Rooms the marble does not get through, under rooms 1 to 4 with these exits, in layout 0.
var refused = []struct {
	start  marble.State
	ramps  string
	reason string
}{
	{marble.State{15134, 624, -99, 148}, "21,55,35,68,0;70,13,85,10,0", "missed bell 1"},
	{marble.State{93736, 1253, -620, 1773}, "6,31,45,36,0;78,33,100,29,1;65,37,99,27,0", "missed bell 3"},
	{marble.State{95916, 1881, -1243, 1885}, "15,25,35,19,0;77,16,100,29,0;46,55,66,68,1;15,60,34,68,0", "escaped"},
	{marble.State{87715, 726, 667, 720}, "74,53,100,60,0", "stuck"},
}

func reset() {
	rooms, builders, tip = avl.Tree{}, avl.Tree{}, 0
	rooms.Set("0", drop())
}

// withExit adds a bare room whose exit is the given state, and returns its id.
func withExit(s marble.State) int {
	id := rooms.Size()
	rooms.Set(itoa(id), &Room{ID: id, Exit: s})
	return id
}

func TestBuild(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))

	id := Build(cross(cur), 0, 0, plan[0])
	uassert.Equal(t, 1, id)
	uassert.Equal(t, "2|1|1", Stats())
	uassert.Equal(t, "1|0|1|1|"+alice.String()+"|31768,677,-254,1033|676|0|"+plan[0]+"|", Run(1, 1))
	uassert.Equal(t, "0|-1|0|0||51200,0,0,0|0|0||1", Run(0, 5))
	uassert.Equal(t, 2, Build(cross(cur), 1, 1, plan[1]))
	// The newest first, the drop last, and the same from the tip with -1.
	lines := strings.Split(Run(-1, 10), "\n")
	uassert.Equal(t, 3, len(lines))
	uassert.True(t, strings.HasPrefix(lines[0], "2|1|2|1|"+alice.String()+"|43746,581,-530,1004|191|1|"))
	uassert.True(t, strings.HasSuffix(lines[1], "|"+plan[0]+"|2"))
	uassert.Equal(t, Run(2, 10), Run(-1, 10))
	uassert.Equal(t, "2|1|2|1", strings.Join(strings.Split(lines[0], "|")[:4], "|"))
	uassert.Equal(t, 1, len(strings.Split(Run(2, 1), "\n")))
}

func TestRun(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	for i, ramps := range plan {
		Build(cross(cur), i, i%3, ramps)
	}
	uassert.Equal(t, 12, len(strings.Split(Run(-1, 12), "\n")))
	uassert.Equal(t, 13, len(strings.Split(Run(-1, 50), "\n"))) // all the rooms and the drop
	uassert.Equal(t, 13, len(strings.Split(Run(-1, 1000), "\n")))
	uassert.Equal(t, "", Run(-1, 0))
	uassert.Equal(t, "", Run(-1, -3))
	uassert.Equal(t, "", Run(999, 5))
	uassert.Equal(t, 6, len(strings.Split(Run(5, 100), "\n"))) // from room 5 down to the drop
	uassert.Equal(t, "13|12|1", Stats())
}

func TestRefusals(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))

	for _, r := range refused {
		parent := withExit(r.start)
		uassert.Equal(t, r.reason, Check(parent, 0, r.ramps))
		uassert.AbortsWithMessage(t, cur, "room refused: "+r.reason, func() {
			Build(cross(cur), parent, 0, r.ramps)
		})
	}

	uassert.AbortsWithMessage(t, cur, "room refused: the parent room does not exist", func() {
		Build(cross(cur), 99, 0, plan[0])
	})
	uassert.AbortsWithMessage(t, cur, "room refused: the parent room does not exist", func() {
		Build(cross(cur), -1, 0, plan[0])
	})
	uassert.AbortsContains(t, cur, "room refused: ramp 1: write it", func() {
		Build(cross(cur), 0, 0, "")
	})
	uassert.AbortsContains(t, cur, "room refused: ramp 1: y must be 10 to 68", func() {
		Build(cross(cur), 0, 0, "10,5,30,20,0;"+plan[0])
	})
	uassert.Equal(t, "the parent room does not exist", Check(-1, 0, plan[0]))
	uassert.Equal(t, "the parent room does not exist", Check(1000, 0, plan[0]))
	uassert.Equal(t, "ramp 3: write it as x1,y1,x2,y2,k", Check(0, 0, plan[0]+";1,2,3"))
	uassert.Equal(t, "ok", Check(0, 0, plan[0]))

	for _, layout := range []int{-1, 3, 1 << 40} {
		uassert.Equal(t, "the bell layout must be 0, 1 or 2", Check(0, layout, plan[0]))
		uassert.Equal(t, "", Bells(0, layout))
	}
	// The bells are part of the check: the same ramps fail in another layout.
	uassert.True(t, strings.HasPrefix(Check(0, 1, plan[0]), "missed bell "))
	uassert.Equal(t, "", Bells(1000, 0))

	// Nothing was kept, not even by the refused rooms.
	uassert.Equal(t, itoa(len(refused)+1)+"|0|0", Stats())
	uassert.Equal(t, 0, len(getRoom(0).Children))
}

func TestMalformedRamps(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	good := plan[0]
	first := "49,41,73,37,1"
	for _, ramps := range []string{
		"", " ", ";", ";;", good + ";", ";" + good, " " + good, good + " ", good + "\n",
		strings.Replace(good, ",", ", ", 1), "+" + good, "0" + good, "-" + good, "9999999999999999999" + good,
		strings.Replace(good, "49", "", 1), strings.Repeat(first+";", 6) + first, good + ";1,2,3,4",
		strings.Replace(good, first, "33,62,54,67,2", 1),
		strings.Replace(good, first, "33,62,33,62,1", 1), // no length
		strings.Replace(good, first, "0,10,100,68,1", 1), // too long
		strings.Replace(good, first, "33,62,54,67,01", 1),
	} {
		if Check(0, 0, ramps) == "ok" {
			t.Errorf("accepted %q", ramps)
		}
		uassert.AbortsContains(t, cur, "room refused: ", func() { Build(cross(cur), 0, 0, ramps) })
	}
	uassert.Equal(t, "1|0|0", Stats())
}

func TestOnlyUsersBuild(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/someone/else"))
	uassert.AbortsWithMessage(t, cur, "only a user account can build a room", func() {
		Build(cross(cur), 0, 0, plan[0])
	})
	uassert.Equal(t, "1|0|0", Stats())
}

func TestBranches(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	Build(cross(cur), 0, 0, plan[0]) // 1
	testing.SetRealm(testing.NewUserRealm(bob))
	// Bob repeats alice's room under the same parent: both are kept.
	uassert.Equal(t, 2, Build(cross(cur), 0, 0, plan[0]))
	uassert.Equal(t, "0|-1|0|0||51200,0,0,0|0|0||1,2", Run(0, 1))
	uassert.Equal(t, 1, getRoom(2).Depth)
}

func TestTip(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	Build(cross(cur), 0, 0, plan[0])
	Build(cross(cur), 1, 1, plan[1])
	// A solo builder extending the tip advances it, and the score does not move.
	uassert.Equal(t, "3|2|1", Stats())
	uassert.Equal(t, 1, getRoom(2).Score)

	testing.SetRealm(testing.NewUserRealm(bob))
	// An equal score on another branch does not take over: room 3 has score 1, like the tip.
	uassert.Equal(t, 3, Build(cross(cur), 0, 0, plan[0]))
	uassert.Equal(t, 1, getRoom(3).Score)
	uassert.Equal(t, "4|2|2", Stats())

	// More hands do: room 4 has score 2, passed from alice to bob.
	uassert.Equal(t, 4, Build(cross(cur), 1, 1, plan[1]))
	uassert.Equal(t, 2, getRoom(4).Score)
	uassert.Equal(t, "5|4|2", Stats())

	// The old branch keeps working: alice extends room 2, which is not the tip, with her own score.
	testing.SetRealm(testing.NewUserRealm(alice))
	Build(cross(cur), 2, 2, plan[2]) // 5
	uassert.Equal(t, 1, getRoom(5).Score)
	uassert.Equal(t, 4, tip)
	// And extending the new tip advances it.
	Build(cross(cur), 4, 0, onFour) // 6
	uassert.Equal(t, 6, tip)
	uassert.Equal(t, 3, getRoom(6).Score)
}

func TestRender(cur realm, t *testing.T) {
	reset()
	empty := Render("")
	uassert.True(t, strings.Contains(empty, "The run is empty"))
	uassert.False(t, strings.Contains(empty, "data:image"))
	uassert.True(t, strings.Contains(empty, WebURL))

	testing.SetRealm(testing.NewUserRealm(alice))
	for i, ramps := range plan {
		Build(cross(cur), i, i%3, ramps)
	}

	// The main run rolls through the last 4 of the 12 rooms, from the entry of room 9.
	home := Render("")
	uassert.True(t, strings.Contains(home, "# Racket"))
	uassert.True(t, strings.Contains(home, "Rooms built: **12**"))
	uassert.True(t, strings.Contains(home, "Builders: **1**"))
	uassert.True(t, strings.Contains(home, "[room 12]("+realmPath()+":room/12)"))
	uassert.True(t, strings.Contains(home, "(/u/"+alice.String()+")"))
	uassert.True(t, strings.Index(home, webLink()) < strings.Index(home, "data:image")) // the link comes first
	uassert.True(t, strings.Contains(home, "("+WebURL+"/?chain="))
	svg := pictureOf(t, home)
	uassert.True(t, strings.HasPrefix(svg, "<svg "))
	uassert.True(t, strings.Contains(svg, ">#9<") && strings.Contains(svg, ">#12<"))
	uassert.False(t, strings.Contains(svg, ">#8<"))
	uassert.True(t, strings.Contains(svg, "<animateMotion path='M189 1l "))
	uassert.True(t, strings.Contains(svg, "calcMode='linear'"))
	uassert.True(t, strings.Contains(svg, "viewBox='0 0 1000 3000'"))
	uassert.True(t, strings.Contains(svg, "stroke='"+hue(alice)+"'"))
	uassert.True(t, strings.Contains(svg, "stroke-dasharray='6 12'")) // a spring
	uassert.Equal(t, 4, strings.Count(svg, "<text "))
	uassert.Equal(t, 12, strings.Count(svg, "<path d='M")-3) // three bells a room, beside the 3 lines between rooms

	// A room: who built it, what it sits on, what sits on it, and the run ending there.
	page := Render("room/5")
	uassert.True(t, strings.Contains(page, "# Room 5"))
	uassert.True(t, strings.Contains(page, "[room 4]("+realmPath()+":room/4)"))
	uassert.True(t, strings.Contains(page, "[room 6]("+realmPath()+":room/6)"))
	uassert.True(t, strings.Contains(page, "`"+plan[4]+"`"))
	uassert.True(t, strings.Contains(page, "("+webLink()+"&room=5)"))
	uassert.True(t, strings.Contains(page, "the marble took 252 steps"))
	uassert.True(t, strings.Contains(pictureOf(t, page), ">#5<"))
	uassert.True(t, strings.Contains(Render("room/12"), "nothing yet"))
	uassert.True(t, strings.Contains(pictureOf(t, Render("room/1")), "viewBox='0 0 1000 750'"))

	uassert.True(t, strings.Contains(Render("room/0"), "the drop"))
	uassert.True(t, strings.Contains(Render("room/0"), ":room/1)"))
	uassert.True(t, strings.Contains(Render("room/999"), "There is no room 999 yet"))
	for _, path := range []string{"nope", "room", "room/", "room/abc", "room/-1", "room/01", "room/+1", "room/1/2",
		"room/99999999999999999999", "ROOM/1", "room/<script>alert(1)</script>", "/", "room/1 "} {
		got := Render(path)
		uassert.True(t, strings.Contains(got, "[Back to the run]("+realmPath()+")"), path)
		uassert.False(t, strings.Contains(got, "<script>"), path)
	}
}

// pictureOf decodes the SVG of the image in a rendered page.
func pictureOf(t *testing.T, md string) string {
	_, rest, found := strings.Cut(md, "data:image/svg+xml;base64,")
	if !found {
		t.Fatal("no picture in the page")
	}
	encoded, _, _ := strings.Cut(rest, ")")
	svg, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatal(err)
	}
	return string(svg)
}

func TestCoinsAreRefused(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	testing.SetOriginSend(chain.Coins{{"ugnot", 1}})
	uassert.AbortsWithMessage(t, cur, "building a room takes no coins", func() {
		Build(cross(cur), 0, 0, plan[0])
	})
	testing.SetOriginSend(nil)
	uassert.Equal(t, "1|0|0", Stats())
}
