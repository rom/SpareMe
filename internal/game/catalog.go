// Package game knows the rules, the levels and the scoring of Spare Me!
//
// The physics runs in the browser. What the server does is keep the books:
// it scores every reported game again with the same rules, checks that it
// is possible, and turns it into points for the top list.
package game

import (
	_ "embed"
	"encoding/json"
	"fmt"
)

// Rules is one rule set; web/js/core/rules.js explains the fields.
type Rules struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Balls    int    `json:"balls"`
	Full     int    `json:"full"`
	Scoring  string `json:"scoring"` // bonus, current or sum
	NoTap    int    `json:"notap"`
	Low      bool   `json:"low"`
	Deadwood bool   `json:"deadwood"`
	Lengths  []int  `json:"lengths"`
}

// Difficulty is one of the six difficulties.
type Difficulty struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	Mult  float64 `json:"mult"`
	Extra int     `json:"extra"` // extra balls in the solo levels
}

// Named is anything with an id and a name.
type Named struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Level is one of the solo levels.
type Level struct {
	ID     int    `json:"id"`
	Title  string `json:"title"`
	Alley  string `json:"alley"`
	Goal   string `json:"goal"` // clear, count, gold, guard or boss
	Rival  string `json:"rival,omitempty"`
	Rules  string `json:"rules,omitempty"`
	Frames int    `json:"frames,omitempty"`
	Balls  int    `json:"balls,omitempty"`
	Need   int    `json:"need,omitempty"` // pins that must fall
	Pins   int    `json:"pins,omitempty"`
	Stars  []int  `json:"stars,omitempty"`
}

// Catalog is everything a game can be made of.
type Catalog struct {
	Rules        []Rules      `json:"rules"`
	Difficulties []Difficulty `json:"difficulties"`
	Alleys       []Named      `json:"alleys"`
	Cast         []Named      `json:"cast"`
	Sabotages    []string     `json:"sabotages"`
	Levels       []Level      `json:"levels"`
}

//go:embed catalog.json
var raw []byte

// Data is the catalogue, written by tools/catalog.mjs from the tables of
// the web client.
var Data = func() (c Catalog) {
	if err := json.Unmarshal(raw, &c); err != nil {
		panic(err)
	}
	return c
}()

// FindRules looks up a rule set.
func FindRules(id string) (*Rules, error) {
	for i := range Data.Rules {
		if Data.Rules[i].ID == id {
			return &Data.Rules[i], nil
		}
	}
	return nil, fmt.Errorf("unknown rules %q", id)
}

// FindDifficulty looks up a difficulty.
func FindDifficulty(id string) (*Difficulty, error) {
	for i := range Data.Difficulties {
		if Data.Difficulties[i].ID == id {
			return &Data.Difficulties[i], nil
		}
	}
	return nil, fmt.Errorf("unknown difficulty %q", id)
}

func known(list []Named, id string) bool {
	for _, x := range list {
		if x.ID == id {
			return true
		}
	}
	return false
}
