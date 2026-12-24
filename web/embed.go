// Package web holds the browser client, embedded into the binary.
package web

import "embed"

// FS is the web client: index.html, css/, js/, fonts/ and icons.
//
//go:embed index.html favicon.svg manifest.webmanifest css js fonts
var FS embed.FS
