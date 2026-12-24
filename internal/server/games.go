package server

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"sync"
	"time"

	"github.com/rom/spareme/internal/game"
)

// liveGame is a game that is being bowled, with its lock and bookkeeping.
type liveGame struct {
	mu        sync.Mutex
	setup     game.Setup
	owner     string // client address
	started   time.Time
	lastUsed  time.Time
	result    *game.Result // set when the game is over
	submitted bool
}

// games keeps the live games in memory.
type games struct {
	mu    sync.Mutex
	m     map[string]*liveGame
	max   int
	maxIP int
	ttl   time.Duration
	now   func() time.Time
}

func newGames(max, maxIP int, ttl time.Duration) *games {
	return &games{m: map[string]*liveGame{}, max: max, maxIP: maxIP, ttl: ttl, now: time.Now}
}

var errTooMany = errors.New("all lanes are taken, please try again later")

func newID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func (gs *games) create(su game.Setup, owner string) (string, error) {
	gs.mu.Lock()
	defer gs.mu.Unlock()
	gs.sweepLocked()
	n, oldest := 0, ""
	for id, g := range gs.m {
		if g.owner != owner {
			continue
		}
		n++
		if oldest == "" || g.lastUsed.Before(gs.m[oldest].lastUsed) {
			oldest = id
		}
	}
	if n >= gs.maxIP {
		delete(gs.m, oldest) // a new game abandons the player's oldest one
	}
	if len(gs.m) >= gs.max {
		return "", errTooMany
	}
	id, t := newID(), gs.now()
	gs.m[id] = &liveGame{setup: su, owner: owner, started: t, lastUsed: t}
	return id, nil
}

func (gs *games) get(id string) *liveGame {
	gs.mu.Lock()
	defer gs.mu.Unlock()
	g := gs.m[id]
	if g != nil {
		g.lastUsed = gs.now()
	}
	return g
}

// sweep drops idle games; call periodically.
func (gs *games) sweep() {
	gs.mu.Lock()
	defer gs.mu.Unlock()
	gs.sweepLocked()
}

func (gs *games) sweepLocked() {
	t := gs.now()
	for id, g := range gs.m {
		if t.Sub(g.lastUsed) > gs.ttl {
			delete(gs.m, id)
		}
	}
}

func (gs *games) count() int {
	gs.mu.Lock()
	defer gs.mu.Unlock()
	return len(gs.m)
}
