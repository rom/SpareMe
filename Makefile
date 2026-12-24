# SpareMe build helpers
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
GOFLAGS ?= -trimpath
LDFLAGS := -s -w -X main.version=$(VERSION)
BIN := bin/spareme

.PHONY: all build test test-go test-js selfplay vet fmt run dev clean install selinux release

all: vet test build

build:
	CGO_ENABLED=0 go build $(GOFLAGS) -ldflags '$(LDFLAGS)' -o $(BIN) ./cmd/spareme

test: test-go test-js

test-go:
	go test ./...

# client tests (physics, rules, catalogue); needs Node.js 18 or later
test-js:
	@if command -v node >/dev/null; then node --test web/test/*.test.mjs; else echo "node not found: skipping the client tests"; fi

# the computer playing itself: make selfplay RULES=snooker A=hard B=normal N=3
selfplay:
	node web/test/selfplay.mjs $(or $(RULES),8ball) $(or $(A),normal) $(or $(B),normal) $(or $(N),3)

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
