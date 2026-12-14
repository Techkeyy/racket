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
		got := Simulate(v.start, v.planks)
		if got.Reason != v.reason || got.OK != (v.reason == "") ||
			got.Exit != v.exit || got.Steps != v.steps || got.Hits != v.hits ||
			checksum(got.Samples) != v.checksum {
			t.Fatalf("vector %d: got %q exit %v steps %d hits %d checksum %d; want %q exit %v steps %d hits %d checksum %d",
				i, got.Reason, got.Exit, got.Steps, got.Hits, checksum(got.Samples),
				v.reason, v.exit, v.steps, v.hits, v.checksum)
		}
	}
}

func TestPath(t *testing.T) {
	samples := []Point{{51200, 0}, {52731, 213}, {52000, 1024 * 3}, {52000, 1024 * 3}}
	if got, want := Path(samples), "l 14 2 -7 28 0 0"; got != want {
		t.Fatalf("Path = %q, want %q", got, want)
	}
}

func TestParsePlanks(t *testing.T) {
	good := "12,20,60,30,0;40,50,80,44,1;10,10,18,10,0"
	planks, err := ParsePlanks(good)
	if err != nil || len(planks) != 3 {
		t.Fatalf("ParsePlanks(%q) = %v, %v", good, planks, err)
	}
	if want := (Plank{40, 50, 80, 44, true}); planks[1] != want {
		t.Fatalf("plank 2 = %v, want %v", planks[1], want)
	}
	// 8 planks, the limits of x, y, length and k.
	if _, err := ParsePlanks(strings.Repeat("0,10,60,10,0;", 7) + "100,68,100,10,1"); err != nil {
		t.Fatalf("limits refused: %v", err)
	}

	two := "12,20,60,30,0;40,50,80,44,1"
	bad := map[string]string{
		"":                   "3 to 8 planks",
		two:                  "3 to 8 planks",
		two + ";" + two[:10]: "x1,y1,x2,y2,k", // third plank is cut short
		strings.Repeat("12,20,60,30,0;", 8) + "12,20,60,30,0": "3 to 8 planks",
		good + ";":                                                "plank 4: write it",
		" " + good:                                                "plank 1: numbers",
		strings.Replace(good, "60", " 60", 1):                     "plank 1: numbers",
		strings.Replace(good, "60", "+60", 1):                     "plank 1: numbers",
		strings.Replace(good, "60", "-60", 1):                     "plank 1: numbers",
		strings.Replace(good, "12", "012", 1):                     "plank 1: numbers",
		strings.Replace(good, "12", "00", 1):                      "plank 1: numbers",
		strings.Replace(good, "12", "1e1", 1):                     "plank 1: numbers",
		strings.Replace(good, "12", "1.5", 1):                     "plank 1: numbers",
		strings.Replace(good, "12", "", 1):                        "plank 1: numbers",
		strings.Replace(good, "12", "1000", 1):                    "plank 1: numbers",
		strings.Replace(good, "12", "99999999999999999999999", 1): "plank 1: numbers",
		strings.Replace(good, "12", "101", 1):                     "x must be 0 to 100",
		strings.Replace(good, "60", "101", 1):                     "x must be 0 to 100",
		strings.Replace(good, "20", "9", 1):                       "y must be 10 to 68",
		strings.Replace(good, "30", "69", 1):                      "y must be 10 to 68",
		strings.Replace(good, "60,30,0", "60,30,2", 1):            "k must be",
		strings.Replace(good, "60,30,0", "60,30,", 1):             "plank 1: numbers",
		strings.Replace(good, "60,30,0", "60,30", 1):              "x1,y1,x2,y2,k",
		strings.Replace(good, "60,30,0", "60,30,0,0", 1):          "x1,y1,x2,y2,k",
		strings.Replace(good, "12,20,60,30", "12,20,12,27", 1):    "length must be 8 to 60", // 7 long
		strings.Replace(good, "12,20,60,30", "0,20,61,20", 1):     "length must be 8 to 60",
		strings.Replace(good, "12,20,60,30", "12,20,12,20", 1):    "length must be 8 to 60",
		strings.Replace(good, ";", ";;", 1):                       "plank 2: write it",
		strings.Replace(good, "12,20", "12\n20", 1):               "plank 1: write it",
	}
	for s, want := range bad {
		planks, err := ParsePlanks(s)
		if err == nil || planks != nil || !strings.Contains(err.Error(), want) {
			t.Errorf("ParsePlanks(%q) = %v, %v; want an error with %q", s, planks, err, want)
		}
	}
}
