package racket

import (
	"chain"
	"encoding/base64"
	"strings"
	"testing"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"

	"gno.land/p/g1xl2gp6v82f6a3hsgeghtlqnj0hl7jlmy6dugkp/racket/marble/v0"
)

var (
	alice = testutils.TestAddress("alice")
	bob   = testutils.TestAddress("bob")
)

// plan[0] works under the drop and plan[i] under plan[i-1]: the first rooms of
// the long run in testdata/vectors.json. Anyone can also repeat a room under its parent.
var plan = []string{
	"33,62,54,67,1;69,65,91,53,0;59,21,95,37,1",
	"5,61,29,68,1;33,20,61,13,0;2,56,28,68,0;40,65,74,56,0",
	"52,61,76,50,1;28,12,54,10,0;6,53,20,64,1",
	"61,37,95,22,0;28,51,46,43,0;41,49,66,65,0;53,42,77,28,0;31,37,45,39,0",
	"9,66,33,68,0;76,19,91,17,0;40,54,76,49,0",
	"26,18,62,23,0;7,32,41,42,1;49,56,73,50,0;14,37,52,45,0",
	"27,44,65,34,1;60,46,91,34,0;59,15,77,19,0",
	"17,36,37,46,0;21,37,47,33,1;68,58,91,51,0",
	"78,40,100,30,0;30,52,66,38,1;1,39,22,50,0",
	"27,48,61,38,0;13,35,28,49,1;34,53,71,56,0",
	"9,45,46,42,0;43,45,83,53,0;0,31,20,42,0",
	"80,12,100,10,0;1,26,39,37,0;49,46,76,50,0;56,25,78,22,0",
}

// Rooms the marble cannot get through, with the state of the parent they are built under.
// They are the refused cases of testdata/vectors.json.
var refused = []struct {
	start  marble.State
	planks string
	reason string
}{
	{marble.State{47291, 514, -895, 860}, "32,21,46,23,1;56,55,86,40,0;77,54,100,65,1;15,32,32,38,1;31,60,53,62,0;11,19,40,10,0;48,42,88,58,0;31,15,44,10,0", "missed plank 1"},
	{marble.State{5489, 1604, -1054, 1492}, "38,55,58,65,0;2,12,42,10,0;5,24,37,33,0;72,56,90,52,0;77,54,100,47,1;57,32,85,39,0;64,55,81,40,1;30,57,61,41,0", "escaped"},
	{marble.State{82915, 1075, 1109, 611}, "3,60,37,68,0;28,52,53,68,0;55,39,87,53,1;3,47,38,33,1;79,50,100,42,1;13,61,34,68,0;22,23,43,32,0", "stuck"},
	{marble.State{72324, 360, -530, 1180}, "60,28,85,13,0;72,40,90,26,0;49,54,89,47,0;66,56,82,40,0;66,19,79,31,0", "missed plank 2"},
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

	id := Build(cross(cur), 0, plan[0])
	uassert.Equal(t, 1, id)
	uassert.Equal(t, "2|1|1", Stats())
	uassert.Equal(t, "1|0|1|1|"+alice.String()+"|52731,213,-532,655|274|"+plan[0]+"|", Run(1, 1))
	uassert.Equal(t, "0|-1|0|0||51200,0,0,0|0||1", Run(0, 5))
	uassert.Equal(t, 2, Build(cross(cur), 1, plan[1]))
	// The newest first, the drop last, and the same from the tip with -1.
	lines := strings.Split(Run(-1, 10), "\n")
	uassert.Equal(t, 3, len(lines))
	uassert.True(t, strings.HasPrefix(lines[0], "2|1|2|1|"+alice.String()+"|39365,398,265,542|301|"))
	uassert.True(t, strings.HasSuffix(lines[1], "|"+plan[0]+"|2"))
	uassert.Equal(t, Run(2, 10), Run(-1, 10))
	uassert.Equal(t, "2|1|2|1", strings.Join(strings.Split(lines[0], "|")[:4], "|"))
	uassert.Equal(t, 1, len(strings.Split(Run(2, 1), "\n")))
}

func TestRun(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	for i, planks := range plan {
		Build(cross(cur), i, planks)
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
		uassert.Equal(t, r.reason, Check(parent, r.planks))
		uassert.AbortsWithMessage(t, cur, "room refused: "+r.reason, func() {
			Build(cross(cur), parent, r.planks)
		})
	}

	uassert.AbortsWithMessage(t, cur, "room refused: the parent room does not exist", func() {
		Build(cross(cur), 99, plan[0])
	})
	uassert.AbortsWithMessage(t, cur, "room refused: the parent room does not exist", func() {
		Build(cross(cur), -1, plan[0])
	})
	uassert.AbortsContains(t, cur, "room refused: a room has 3 to 8 planks", func() {
		Build(cross(cur), 0, "")
	})
	uassert.AbortsContains(t, cur, "room refused: plank 1: y must be 10 to 68", func() {
		Build(cross(cur), 0, "10,5,30,20,0;"+plan[0])
	})
	uassert.Equal(t, "the parent room does not exist", Check(-1, plan[0]))
	uassert.Equal(t, "the parent room does not exist", Check(1000, plan[0]))
	uassert.Equal(t, "plank 4: write it as x1,y1,x2,y2,k", Check(0, plan[0]+";1,2,3"))
	uassert.Equal(t, "ok", Check(0, plan[0]))

	// Nothing was kept, not even by the refused rooms.
	uassert.Equal(t, itoa(len(refused)+1)+"|0|0", Stats())
	uassert.Equal(t, 0, len(getRoom(0).Children))
}

func TestMalformedPlanks(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	good := plan[0]
	for _, planks := range []string{
		"", " ", ";", ";;", good + ";", ";" + good, " " + good, good + " ", good + "\n",
		strings.Replace(good, ",", ", ", 1), strings.Replace(good, "33", "+33", 1),
		strings.Replace(good, "33", "033", 1), strings.Replace(good, "33", "-3", 1),
		strings.Replace(good, "33", "99999999999999999999", 1), strings.Replace(good, "33", "", 1),
		strings.Repeat("33,62,54,67,1;", 9), strings.Repeat("33,62,54,67,1;", 2) + "33,62,54,67",
		"33,62,54,67,2;" + strings.Repeat("33,62,54,67,1;", 2)[:28], // k = 2 with too few planks
		strings.Replace(good, "33,62,54,67,1", "33,62,54,67,2", 1),
		strings.Replace(good, "33,62,54,67,1", "33,62,33,62,1", 1), // no length
		strings.Replace(good, "33,62,54,67,1", "0,10,100,68,1", 1), // too long
		strings.Replace(good, "33,62,54,67,1", "33,62,54,67,01", 1),
	} {
		if Check(0, planks) == "ok" {
			t.Errorf("accepted %q", planks)
		}
		uassert.AbortsContains(t, cur, "room refused: ", func() { Build(cross(cur), 0, planks) })
	}
	uassert.Equal(t, "1|0|0", Stats())
}

func TestOnlyUsersBuild(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/someone/else"))
	uassert.AbortsWithMessage(t, cur, "only a user account can build a room", func() {
		Build(cross(cur), 0, plan[0])
	})
	uassert.Equal(t, "1|0|0", Stats())
}

func TestBranches(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	Build(cross(cur), 0, plan[0]) // 1
	testing.SetRealm(testing.NewUserRealm(bob))
	// Bob repeats alice's room under the same parent: both are kept.
	uassert.Equal(t, 2, Build(cross(cur), 0, plan[0]))
	uassert.Equal(t, "0|-1|0|0||51200,0,0,0|0||1,2", Run(0, 1))
	uassert.Equal(t, 1, getRoom(2).Depth)
}

func TestTip(cur realm, t *testing.T) {
	reset()
	testing.SetRealm(testing.NewUserRealm(alice))
	Build(cross(cur), 0, plan[0])
	Build(cross(cur), 1, plan[1])
	// A solo builder extending the tip advances it, and the score does not move.
	uassert.Equal(t, "3|2|1", Stats())
	uassert.Equal(t, 1, getRoom(2).Score)

	testing.SetRealm(testing.NewUserRealm(bob))
	// An equal score on another branch does not take over: room 3 has score 1, like the tip.
	uassert.Equal(t, 3, Build(cross(cur), 0, plan[0]))
	uassert.Equal(t, 1, getRoom(3).Score)
	uassert.Equal(t, "4|2|2", Stats())

	// More hands do: room 4 has score 2, passed from alice to bob.
	uassert.Equal(t, 4, Build(cross(cur), 1, plan[1]))
	uassert.Equal(t, 2, getRoom(4).Score)
	uassert.Equal(t, "5|4|2", Stats())

	// The old branch keeps working: alice extends room 2, which is not the tip, with her own score.
	testing.SetRealm(testing.NewUserRealm(alice))
	Build(cross(cur), 2, plan[2]) // 5
	uassert.Equal(t, 1, getRoom(5).Score)
	uassert.Equal(t, 4, tip)
	// And extending the new tip advances it.
	Build(cross(cur), 4, plan[2]) // 6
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
	for i, planks := range plan {
		Build(cross(cur), i, planks)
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
	uassert.True(t, strings.Contains(svg, "<animateMotion path='M920 8l "))
	uassert.True(t, strings.Contains(svg, "calcMode='linear'"))
	uassert.True(t, strings.Contains(svg, "viewBox='0 0 1000 3000'"))
	uassert.True(t, strings.Contains(svg, "stroke='"+hue(alice)+"'"))
	uassert.True(t, strings.Contains(svg, "stroke-dasharray='6 12'")) // a spring
	uassert.Equal(t, 4, strings.Count(svg, "<text "))

	// A room: who built it, what it sits on, what sits on it, and the run ending there.
	page := Render("room/5")
	uassert.True(t, strings.Contains(page, "# Room 5"))
	uassert.True(t, strings.Contains(page, "[room 4]("+realmPath()+":room/4)"))
	uassert.True(t, strings.Contains(page, "[room 6]("+realmPath()+":room/6)"))
	uassert.True(t, strings.Contains(page, "`"+plan[4]+"`"))
	uassert.True(t, strings.Contains(page, "("+webLink()+"&room=5)"))
	uassert.True(t, strings.Contains(page, "the marble took 391 steps"))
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
		Build(cross(cur), 0, plan[0])
	})
	testing.SetOriginSend(nil)
	uassert.Equal(t, "1|0|0", Stats())
}
