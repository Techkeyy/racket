package marble

import (
	"strings"
	"testing"
)

// checksum is the fingerprint of a path that the vectors use.
func checksum(samples []Point) int {
	h := 0
	for _, p := range samples {
		h = (h*31 + p.X*7 + p.Y) % 1000003
	}
	return h
}

func TestVectors(t *testing.T) {
	if len(vectors) != 160 {
		t.Fatalf("have %d vectors, want 160", len(vectors))
	}
	for i, v := range vectors {
		got := Simulate(v.start, v.ramps, v.bells)
		if got.Reason != v.reason || got.OK != (v.reason == "") ||
			got.Exit != v.exit || got.Steps != v.steps || got.Hits != v.hits || !equal(got.Rings, v.rings) ||
			checksum(got.Samples) != v.checksum {
			t.Fatalf("vector %d: got %q exit %v steps %d hits %d checksum %d; want %q exit %v steps %d hits %d checksum %d",
				i, got.Reason, got.Exit, got.Steps, got.Hits, checksum(got.Samples),
				v.reason, v.exit, v.steps, v.hits, v.checksum)
		}
	}
}

func equal(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestBells(t *testing.T) {
	if len(layouts) != 129 {
		t.Fatalf("have %d layouts, want 129", len(layouts))
	}
	for _, l := range layouts {
		for i, b := range Bells(l.parent, l.layout) {
			if b != l.bells[i] {
				t.Fatalf("bell %d under %d, layout %d: got %v, want %v", i+1, l.parent, l.layout, b, l.bells[i])
			}
		}
	}
}

func TestPath(t *testing.T) {
	samples := []Point{{51200, 0}, {52731, 213}, {52000, 1024 * 3}, {52000, 1024 * 3}}
	if got, want := Path(samples), "l 14 2 -7 28 0 0"; got != want {
		t.Fatalf("Path = %q, want %q", got, want)
	}
}

func TestParseRamps(t *testing.T) {
	good := "12,20,60,30,0;40,50,80,44,1;10,10,18,10,0"
	ramps, err := ParseRamps(good)
	if err != nil || len(ramps) != 3 {
		t.Fatalf("ParseRamps(%q) = %v, %v", good, ramps, err)
	}
	if want := (Ramp{40, 50, 80, 44, true}); ramps[1] != want {
		t.Fatalf("ramp 2 = %v, want %v", ramps[1], want)
	}
	// 6 ramps, the limits of x, y, length and k.
	if _, err := ParseRamps(strings.Repeat("0,10,60,10,0;", 5) + "100,68,100,10,1"); err != nil {
		t.Fatalf("limits refused: %v", err)
	}

	two := "12,20,60,30,0;40,50,80,44,1"
	if one, err := ParseRamps("12,20,60,30,0"); err != nil || len(one) != 1 {
		t.Fatalf("one ramp refused: %v", err)
	}
	bad := map[string]string{
		"":                   "ramp 1: write it",
		two + ";" + two[:10]: "x1,y1,x2,y2,k", // third ramp is cut short
		strings.Repeat("12,20,60,30,0;", 6) + "12,20,60,30,0": "1 to 6 ramps",
		good + ";":                                                "ramp 4: write it",
		" " + good:                                                "ramp 1: numbers",
		strings.Replace(good, "60", " 60", 1):                     "ramp 1: numbers",
		strings.Replace(good, "60", "+60", 1):                     "ramp 1: numbers",
		strings.Replace(good, "60", "-60", 1):                     "ramp 1: numbers",
		strings.Replace(good, "12", "012", 1):                     "ramp 1: numbers",
		strings.Replace(good, "12", "00", 1):                      "ramp 1: numbers",
		strings.Replace(good, "12", "1e1", 1):                     "ramp 1: numbers",
		strings.Replace(good, "12", "1.5", 1):                     "ramp 1: numbers",
		strings.Replace(good, "12", "", 1):                        "ramp 1: numbers",
		strings.Replace(good, "12", "1000", 1):                    "ramp 1: numbers",
		strings.Replace(good, "12", "99999999999999999999999", 1): "ramp 1: numbers",
		strings.Replace(good, "12", "101", 1):                     "x must be 0 to 100",
		strings.Replace(good, "60", "101", 1):                     "x must be 0 to 100",
		strings.Replace(good, "20", "9", 1):                       "y must be 10 to 68",
		strings.Replace(good, "30", "69", 1):                      "y must be 10 to 68",
		strings.Replace(good, "60,30,0", "60,30,2", 1):            "k must be",
		strings.Replace(good, "60,30,0", "60,30,", 1):             "ramp 1: numbers",
		strings.Replace(good, "60,30,0", "60,30", 1):              "x1,y1,x2,y2,k",
		strings.Replace(good, "60,30,0", "60,30,0,0", 1):          "x1,y1,x2,y2,k",
		strings.Replace(good, "12,20,60,30", "12,20,12,27", 1):    "length must be 8 to 60", // 7 long
		strings.Replace(good, "12,20,60,30", "0,20,61,20", 1):     "length must be 8 to 60",
		strings.Replace(good, "12,20,60,30", "12,20,12,20", 1):    "length must be 8 to 60",
		strings.Replace(good, ";", ";;", 1):                       "ramp 2: write it",
		strings.Replace(good, "12,20", "12\n20", 1):               "ramp 1: write it",
	}
	for s, want := range bad {
		ramps, err := ParseRamps(s)
		if err == nil || ramps != nil || !strings.Contains(err.Error(), want) {
			t.Errorf("ParseRamps(%q) = %v, %v; want an error with %q", s, ramps, err, want)
		}
	}
}
