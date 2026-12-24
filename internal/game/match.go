package game

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"time"
)

// CupRounds is the number of matches of a Cup night: eight bowlers.
const CupRounds = 3

// Setup is what a game is started with.
type Setup struct {
	Name       string `json:"name"`
	Mode       string `json:"mode"` // quick, solo or cup
	Rules      string `json:"rules"`
	Difficulty string `json:"difficulty"`
	Alley      string `json:"alley"`
	Length     int    `json:"length"`
	Level      int    `json:"level"`
	Bowler     string `json:"bowler"`
	Rivals     int    `json:"rivals"` // computer players at the table
}

// Validate checks the setup and fills in what the mode decides.
func (s *Setup) Validate() error {
	if _, err := FindDifficulty(s.Difficulty); err != nil {
		return err
	}
	if !known(Data.Cast, s.Bowler) {
		return errors.New("unknown bowler")
	}
	switch s.Mode {
	case "solo":
		if s.Level < 1 || s.Level > len(Data.Levels) {
			return errors.New("unknown level")
		}
		l := &Data.Levels[s.Level-1]
		s.Alley, s.Rules, s.Length = l.Alley, l.Rules, l.Frames
		return nil
	case "cup":
		s.Rules, s.Length = "cup", 3
	case "quick":
	default:
		return errors.New("unknown mode")
	}
	s.Level = 0
	if !known(Data.Alleys, s.Alley) {
		return errors.New("unknown alley")
	}
	if s.Rivals < 0 || s.Rivals > 5 {
		return errors.New("too many rivals")
	}
	r, err := FindRules(s.Rules)
	if err != nil {
		return err
	}
	if s.Length == 0 {
		s.Length = r.Lengths[0]
	}
	if !slices.Contains(r.Lengths, s.Length) {
		return errors.New("unknown length")
	}
	return nil
}

// UnmarshalJSON reads a throw from the pair [points, cleared].
func (r *Roll) UnmarshalJSON(b []byte) error {
	var v [2]int
	if err := json.Unmarshal(b, &v); err != nil {
		return errors.New("a throw is [points, cleared]")
	}
	r.Points, r.Cleared = v[0], v[1] != 0
	return nil
}

// Report is what the client sends when a game is over.
type Report struct {
	Rounds [][]Roll `json:"rounds"` // one list per game bowled (a cup has up to three)
	Won    bool     `json:"won"`    // quick and cup: beat everybody
	Rival  int      `json:"rival"`  // boss levels: the rival's total
	Throws int      `json:"throws"` // trick levels
	Pins   int      `json:"pins"`
	Done   bool     `json:"done"`
}

// Result is the server's verdict.
type Result struct {
	Points int64  `json:"points"`
	Total  int    `json:"total"` // on the score sheet
	Stars  int    `json:"stars"`
	Won    bool   `json:"won"`
	Text   string `json:"-"`
}

// ErrTooFast is returned for games that ended sooner than anyone can bowl.
var ErrTooFast = errors.New("that was too fast to be true")

// Finish checks a report and works out the points. elapsed is the time
// since the game began on the server's clock, perThrow the least a throw takes.
func Finish(s Setup, rep Report, elapsed, perThrow time.Duration) (Result, error) {
	var res Result
	d, err := FindDifficulty(s.Difficulty)
	if err != nil {
		return res, err
	}
	if s.Mode == "solo" && Data.Levels[s.Level-1].Goal != "boss" {
		return trick(&Data.Levels[s.Level-1], d, rep, elapsed, perThrow)
	}
	r, err := FindRules(s.Rules)
	if err != nil {
		return res, err
	}
	rounds := 1
	if s.Mode == "cup" {
		rounds = CupRounds
	}
	if len(rep.Rounds) < 1 || len(rep.Rounds) > rounds {
		return res, errors.New("wrong number of games")
	}
	throws, q := 0, 0.0
	for _, list := range rep.Rounds {
		sc := NewScorer(r, s.Length)
		for i, roll := range list {
			if err := sc.Add(roll); err != nil {
				return res, fmt.Errorf("throw %d: %w", i+1, err)
			}
		}
		if !sc.Over() {
			return res, errors.New("the game is not finished")
		}
		throws += len(list)
		res.Total += sc.Total()
		q += quality(r, s.Length, sc.Total())
	}
	if elapsed < time.Duration(throws)*perThrow {
		return res, ErrTooFast
	}
	switch s.Mode {
	case "solo":
		res.Won = better(r, res.Total, rep.Rival) && rep.Rival >= 0
		res.Stars = bossStars(res.Won, res.Total, rep.Rival)
		res.Points = int64(math.Round(float64(res.Stars) * 200 * d.Mult))
	case "cup":
		res.Won = rep.Won && len(rep.Rounds) == CupRounds
		p := 350 * q
		if res.Won {
			p += 500
		}
		res.Points = int64(math.Round(p * d.Mult))
	default:
		res.Won = rep.Won && s.Rivals > 0
		share := math.Pow(float64(s.Length)/float64(r.Lengths[0]), 0.7)
		if r.ID == "cup" {
			share = math.Pow(0.3, 0.7)
		}
		p := 1000 * q * share
		if res.Won {
			p *= 1.2
		}
		res.Points = int64(math.Round(p * d.Mult))
	}
	return res, nil
}

func trick(l *Level, d *Difficulty, rep Report, elapsed, perThrow time.Duration) (Result, error) {
	res := Result{Total: rep.Pins}
	balls := max(1, l.Balls+d.Extra)
	if rep.Throws < 1 || rep.Throws > balls || rep.Pins < 0 || rep.Pins > l.Pins {
		return res, errRoll
	}
	if elapsed < time.Duration(rep.Throws)*perThrow {
		return res, ErrTooFast
	}
	if !rep.Done {
		return res, nil
	}
	if rep.Pins < l.Need {
		return res, errors.New("the goal was not reached")
	}
	v := rep.Throws
	res.Stars, res.Won = 1, true
	if l.Goal == "count" {
		v = rep.Pins
		if v >= l.Stars[0] {
			res.Stars = 3
		} else if v >= l.Stars[1] {
			res.Stars = 2
		}
	} else if v <= l.Stars[0] {
		res.Stars = 3
	} else if v <= l.Stars[1] {
		res.Stars = 2
	}
	res.Points = int64(math.Round(float64(100*res.Stars+20*(balls-rep.Throws)) * d.Mult))
	return res, nil
}

func better(r *Rules, a, b int) bool {
	if r.Low {
		return a < b
	}
	return a > b
}

func bossStars(win bool, mine, theirs int) int {
	if !win {
		return 0
	}
	m := math.Abs(float64(mine-theirs)) / math.Max(1, math.Max(float64(mine), float64(theirs)))
	switch {
	case m >= 0.25:
		return 3
	case m >= 0.1:
		return 2
	}
	return 1
}
