package game

import (
	"encoding/json"
	"errors"
	"os"
	"testing"
	"time"
)

type sheet struct {
	Rules  string `json:"rules"`
	Length int    `json:"length"`
	Rolls  []Roll `json:"rolls"`
	Total  int    `json:"total"`
}

func sheets(t *testing.T) (out []sheet) {
	t.Helper()
	b, err := os.ReadFile("../../web/test/scores.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// The client's tests score the same games.
func TestScores(t *testing.T) {
	for i, g := range sheets(t) {
		r, err := FindRules(g.Rules)
		if err != nil {
			t.Fatal(err)
		}
		s := NewScorer(r, g.Length)
		for j, x := range g.Rolls {
			if err := s.Add(x); err != nil {
				t.Fatalf("game %d (%s) throw %d: %v", i, g.Rules, j+1, err)
			}
		}
		if s.Total() != g.Total || !s.Over() {
			t.Errorf("game %d (%s): %d, over %v, want %d", i, g.Rules, s.Total(), s.Over(), g.Total)
		}
		if s.Rolls() != len(g.Rolls) {
			t.Errorf("game %d: %d throws, want %d", i, s.Rolls(), len(g.Rolls))
		}
		if q := quality(r, g.Length, g.Total); q < 0 || q > 1.2 {
			t.Errorf("game %d: quality %v", i, q)
		}
	}
}

func TestImpossibleThrows(t *testing.T) {
	r, _ := FindRules("tenpin")
	for _, list := range [][]Roll{
		{{11, true}}, {{-1, false}}, {{10, false}}, {{4, true}}, {{6, false}, {5, true}}, {{6, false}, {4, false}},
	} {
		s := NewScorer(r, 10)
		var err error
		for _, x := range list {
			err = s.Add(x)
		}
		if err == nil {
			t.Errorf("%v accepted", list)
		}
	}
}

func TestSetup(t *testing.T) {
	good := []Setup{
		{Mode: "quick", Rules: "ninepin", Difficulty: "easy", Alley: "ship", Bowler: "moose"},
		{Mode: "cup", Difficulty: "insane", Alley: "moon", Bowler: "duck"},
		{Mode: "solo", Difficulty: "normal", Level: 40, Bowler: "goat"},
	}
	for i := range good {
		if err := good[i].Validate(); err != nil {
			t.Errorf("%+v: %v", good[i], err)
		}
	}
	if good[0].Length != 20 || good[1].Rules != "cup" || good[2].Alley != "palace" || good[2].Length != 5 {
		t.Errorf("not filled in: %+v", good)
	}
	for _, s := range []Setup{
		{Mode: "quick", Rules: "croquet", Difficulty: "easy", Alley: "ship", Bowler: "moose"},
		{Mode: "quick", Rules: "tenpin", Difficulty: "easy", Alley: "ship", Bowler: "moose", Length: 7},
		{Mode: "quick", Rules: "tenpin", Difficulty: "godlike", Alley: "ship", Bowler: "moose"},
		{Mode: "quick", Rules: "tenpin", Difficulty: "easy", Alley: "garage", Bowler: "moose"},
		{Mode: "quick", Rules: "tenpin", Difficulty: "easy", Alley: "ship", Bowler: "unicorn"},
		{Mode: "solo", Difficulty: "normal", Level: 41, Bowler: "goat"},
		{Mode: "", Difficulty: "normal", Bowler: "goat"},
	} {
		if err := s.Validate(); err == nil {
			t.Errorf("%+v accepted", s)
		}
	}
}

func TestFinish(t *testing.T) {
	strikes := func(n int) []Roll {
		l := make([]Roll, n)
		for i := range l {
			l[i] = Roll{10, true}
		}
		return l
	}
	quick := Setup{Mode: "quick", Rules: "tenpin", Difficulty: "normal", Alley: "classic", Length: 10, Bowler: "moose", Rivals: 1}
	res, err := Finish(quick, Report{Rounds: [][]Roll{strikes(12)}, Won: true}, time.Hour, time.Second)
	if err != nil || res.Total != 300 || !res.Won || res.Points < 1000 {
		t.Errorf("%+v %v", res, err)
	}
	if _, err := Finish(quick, Report{Rounds: [][]Roll{strikes(12)}}, 5*time.Second, time.Second); !errors.Is(err, ErrTooFast) {
		t.Errorf("too fast: %v", err)
	}
	if _, err := Finish(quick, Report{Rounds: [][]Roll{strikes(11)}}, time.Hour, time.Second); err == nil {
		t.Error("unfinished game accepted")
	}
	if _, err := Finish(quick, Report{Rounds: [][]Roll{strikes(12), strikes(12)}}, time.Hour, time.Second); err == nil {
		t.Error("two games accepted")
	}
	cup := Setup{Mode: "cup", Rules: "cup", Difficulty: "hard", Length: 3}
	res, err = Finish(cup, Report{Rounds: [][]Roll{strikes(5), strikes(5), strikes(5)}, Won: true}, time.Hour, time.Second)
	if err != nil || !res.Won || res.Total != 270 {
		t.Errorf("cup: %+v %v", res, err)
	}
	if res, _ = Finish(cup, Report{Rounds: [][]Roll{strikes(5)}, Won: true}, time.Hour, time.Second); res.Won {
		t.Error("cup won in one round")
	}
}

func TestSoloLevels(t *testing.T) {
	if len(Data.Levels) < 40 {
		t.Fatalf("%d levels", len(Data.Levels))
	}
	for _, l := range Data.Levels {
		s := Setup{Mode: "solo", Difficulty: "normal", Level: l.ID, Bowler: "moose"}
		if err := s.Validate(); err != nil {
			t.Fatal(err)
		}
		if l.Goal == "boss" {
			if _, err := FindRules(l.Rules); err != nil || !known(Data.Cast, l.Rival) {
				t.Errorf("level %d: %v", l.ID, err)
			}
			continue
		}
		res, err := Finish(s, Report{Throws: 1, Pins: l.Pins, Done: true}, time.Minute, time.Second)
		if err != nil || res.Stars != 3 || res.Points < 300 {
			t.Errorf("level %d: %+v %v", l.ID, res, err)
		}
		if res, err = Finish(s, Report{Throws: l.Balls, Pins: 0}, time.Minute, time.Second); err != nil || res.Points != 0 || res.Won {
			t.Errorf("level %d lost: %+v %v", l.ID, res, err)
		}
		if _, err = Finish(s, Report{Throws: 1, Pins: l.Need - 1, Done: true}, time.Minute, time.Second); err == nil {
			t.Errorf("level %d: goal missed but accepted", l.ID)
		}
		if _, err = Finish(s, Report{Throws: 99, Pins: l.Pins, Done: true}, time.Hour, time.Second); err == nil {
			t.Errorf("level %d: 99 throws accepted", l.ID)
		}
	}
}
