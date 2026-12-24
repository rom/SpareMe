package game

import "errors"

// Roll is one throw: the points of the pins it felled and whether that
// cleared the rack.
type Roll struct {
	Points  int
	Cleared bool
}

// Scorer keeps the score sheet of one player. It is the Go twin of
// Scorer in web/js/core/rules.js; web/test/scores.json tests both.
type Scorer struct {
	r      *Rules
	length int
	frames [][]int
	rack   int // where the current rack started in this frame
	left   int // points still standing
	over   bool
}

// NewScorer starts a sheet with the given number of frames.
func NewScorer(r *Rules, length int) *Scorer {
	return &Scorer{r: r, length: length, frames: [][]int{{}}, left: r.Full}
}

// Over tells whether the game is finished.
func (s *Scorer) Over() bool { return s.over }

// Rolls is the number of throws so far.
func (s *Scorer) Rolls() (n int) {
	for _, f := range s.frames {
		n += len(f)
	}
	return n
}

var errRoll = errors.New("impossible throw")

// Add records a throw.
func (s *Scorer) Add(roll Roll) error {
	r := s.r
	if s.over {
		return errors.New("the game is already over")
	}
	p, cleared := roll.Points, roll.Cleared
	if p < 0 || p > s.left || cleared != (p == s.left) {
		return errRoll
	}
	s.left -= p
	i := len(s.frames) - 1
	f := s.frames[i]
	in := len(f) - s.rack
	if r.Low && p == 0 { // a miss costs everything that stands
		p = r.Full
		for _, x := range f[s.rack:] {
			p -= x
		}
		cleared = true
	}
	if r.NoTap > 0 && in == 0 && p >= r.NoTap {
		p, cleared = r.Full, true
	}
	f = append(f, p)
	s.frames[i] = f
	reset, done, last := false, false, i == s.length-1
	switch {
	case r.Scoring == "sum":
		done = true
		reset = i+1 <= s.length/2 || cleared
	case last && r.Scoring == "bonus":
		marked := f[0] == r.Full || (len(f) >= 2 && f[0]+f[1] == r.Full)
		max := 2
		if r.Balls == 3 || marked {
			max = 3
		}
		done = len(f) >= max
		if cleared {
			reset, s.rack = true, len(f)
		}
	default:
		done = cleared || len(f) >= r.Balls
		reset = done
	}
	if reset {
		s.left = r.Full
	}
	if done {
		s.rack = 0
		if last {
			s.over = true
		} else {
			s.frames = append(s.frames, []int{})
		}
	}
	return nil
}

// Total is the score so far.
func (s *Scorer) Total() (t int) {
	r := s.r
	for i, f := range s.frames {
		sum := 0
		for _, x := range f {
			sum += x
		}
		strike := len(f) > 0 && f[0] == r.Full
		spare := !strike && len(f) >= 2 && f[0]+f[1] == r.Full
		switch {
		case r.Scoring == "current" && strike:
			sum = 30
		case r.Scoring == "current" && spare:
			sum = 10 + f[0]
		case r.Scoring == "bonus" && i < s.length-1 && (strike || spare):
			n := 1
			if strike {
				n = 2
			}
			sum = r.Full
			for _, g := range s.frames[i+1:] {
				for _, x := range g {
					if n > 0 {
						sum += x
						n--
					}
				}
			}
		}
		t += sum
	}
	return t
}

// par is an excellent score per frame, so that points mean about the same
// under every rule set. Nobody has ever bowled 300 in duckpin.
var par = map[string]float64{"duckpin": 20, "candlepin": 18, "fivepin": 42, "ninepin": 7.5, "notap": 30, "tenpin": 27, "cup": 27, "world": 27}

// quality rates a score from 0 to about 1.2.
func quality(r *Rules, length, total int) float64 {
	n := float64(length)
	if r.Low {
		return max(0, 1.1-float64(total)/(16*n))
	}
	return min(1.2, float64(total)/(par[r.ID]*n))
}
