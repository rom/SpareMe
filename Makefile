# SpareMe build helpers
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
GOFLAGS ?= -trimpath
LDFLAGS := -s -w -X main.version=$(VERSION)
BIN := bin/spareme

.PHONY: all build test test-go test-js selfplay solve catalog art vet fmt run dev clean install selinux release

all: vet test build

build:
	CGO_ENABLED=0 go build $(GOFLAGS) -ldflags '$(LDFLAGS)' -o $(BIN) ./cmd/spareme

test: test-go test-js

test-go:
	go test ./...

# client tests (physics, rules, catalogue); needs Node.js 18 or later
test-js:
	@if command -v node >/dev/null; then node --test web/test/*.test.mjs; else echo "node not found: skipping the client tests"; fi

# the computer playing itself: make selfplay RULES=duckpin ALLEY=moon N=5
selfplay:
	node tools/selfplay.mjs $(or $(RULES),tenpin) $(or $(ALLEY),classic) $(or $(N),5)

# proof that every solo level can be done: make solve FROM=1 TO=10
solve:
	node tools/solve.mjs $(or $(FROM),1) $(or $(TO),40)

# what the server knows about rules and levels, from the client's tables
catalog:
	node tools/catalog.mjs

# the pictures in web/img (needs Playwright with Chromium)
art:
	node tools/art.mjs
	node tools/scenes.mjs

vet:
	go vet ./...

fmt:
	gofmt -s -w cmd internal web

# run with the embedded client
run: build
	./$(BIN) -listen 127.0.0.1 -data-dir data

# serve web/ straight from disk so client edits need only a reload
dev: build
	./$(BIN) -listen 127.0.0.1 -data-dir data -static-dir web

install: build
	sudo ./scripts/install.sh

selinux:
	cd deploy/selinux && ./build.sh

# static binaries for the usual Linux targets
release:
	mkdir -p dist
	for arch in amd64 arm64; do \
	  CGO_ENABLED=0 GOOS=linux GOARCH=$$arch go build $(GOFLAGS) -ldflags '$(LDFLAGS)' -o dist/spareme-linux-$$arch ./cmd/spareme; \
	done

clean:
	rm -rf bin dist
