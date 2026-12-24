package store

import (
	"testing"
	"time"
)

func TestLevels(t *testing.T) {
	cases := []struct {
		xp   int64
		want int
	}{{0, 1}, {99, 1}, {100, 2}, {299, 2}, {300, 3}, {600, 4}}
	for _, c := range cases {
		if got := Level(c.xp); got != c.want {
			t.Errorf("Level(%d) = %d, want %d", c.xp, got, c.want)
		}
	}
	if Title(1) != "Rack Boy" || Title(1000) != "Grand Master" {
		t.Error("titles")
	}
}

func TestCleanName(t *testing.T) {
	for _, ok := range []string{"Ada", "Big Tony", "o'neil", "x_y-z.1"} {
		if _, err := CleanName(ok); err != nil {
			t.Errorf("%q rejected: %v", ok, err)
		}
	}
	for _, bad := range []string{"", "<script>", "a\u202eb", "seventeen chars!!"} {
		if _, err := CleanName(bad); err == nil {
			t.Errorf("%q accepted", bad)
		}
	}
}

func TestScoresPersistAndRank(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir, 3, 10)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	for i, sc := range []int64{50, 300, 120, 10} {
		if _, err := s.Add(Entry{Name: "P", Score: sc, Difficulty: "normal", Date: now.Add(time.Duration(i))}); err != nil {
			t.Fatal(err)
		}
	}
	rank, err := s.Add(Entry{Name: "Q", Score: 200, Difficulty: "normal", Date: now})
	if err != nil || rank != 2 {
		t.Fatalf("rank %d err %v", rank, err)
	}
	s.Add(Entry{Name: "H", Score: 999, Difficulty: "hard", Date: now})

	s2, err := Open(dir, 3, 10)
	if err != nil {
		t.Fatal(err)
	}
	top := s2.Top("normal", 10)
	if len(top) != 3 || top[0].Score != 300 || top[1].Score != 200 || top[2].Score != 120 {
		t.Fatalf("normal list after reload: %+v", top)
	}
	all := s2.Top("all", 2)
	if len(all) != 2 || all[0].Score != 999 {
		t.Fatalf("overall list: %+v", all)
	}
}

func TestProfiles(t *testing.T) {
	s, _ := Open(t.TempDir(), 10, 10)
	if _, err := s.Update("Ada", func(p *Profile) { p.XP += 120 }); err != nil {
		t.Fatal(err)
	}
	p := s.Profile("ada")
	if p.XP != 120 {
		t.Fatalf("profile lookup is not case-insensitive: %+v", p)
	}
}

func TestProfileCopyIsolated(t *testing.T) {
	s, _ := Open(t.TempDir(), 10, 10)
	p, _ := s.Update("Ada", func(p *Profile) { p.Tour["hard"] = 2 })
	p.Tour["hard"] = 7
	if got := s.Profile("Ada").Tour["hard"]; got != 2 {
		t.Fatalf("profile map shared with caller: %d", got)
	}
}
