// Package db embeds SQL migration files for the API.
package db

import "embed"

// Migrations contains all SQL migration files under db/migrations.
//
//go:embed migrations/*.up.sql
var Migrations embed.FS
