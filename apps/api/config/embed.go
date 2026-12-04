// Package configfiles embeds environment YAML config files (dev.yaml, prod.yaml).
package configfiles

import "embed"

// Files holds the embedded environment configuration files.
//
//go:embed *.yaml
var Files embed.FS
