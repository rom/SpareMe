// Package web holds the browser client, embedded into the binary.
package web

import "embed"

// FS is the web client: index.html and what it loads.
//
//go:embed index.html favicon.svg manifest.webmanifest css js fonts vendor models img
var FS embed.FS
