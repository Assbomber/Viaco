# Viaco monorepo — common developer commands.
# Run `make` or `make help` to list targets.

SHELL := /bin/bash
.DEFAULT_GOAL := help

# ---------- Pinned tool versions (single source of truth) ----------
GO_VERSION   := 1.27.4
NODE_VERSION := 26.13.1
PNPM_VERSION := 12.23.0
LEFTHOOK_VERSION := 2.2.4

# Tools are installed inside the repo, so they never clash with global installs.
TOOLS_DIR := $(CURDIR)/.tools
TOOLS_PATH := $(TOOLS_DIR)/bin:$(TOOLS_DIR)/go/bin:$(TOOLS_DIR)/node/bin:$(TOOLS_DIR)/pnpm/bin
export PATH := $(TOOLS_PATH):$(PATH)
export GOTOOLCHAIN := local

API_DIR := apps/api
WEB_DIR := apps/web

.PHONY: help setup tools env hooks hooks-run dev dev-web dev-api dev-worker infra-up infra-down sync-cities build build-web build-api test-db test-storage \
        lint lint-web lint-api fmt test test-api clean clean-tools

help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "; printf "\nUsage: make <target>\n\n"} \
		/^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@echo

## ---------- Setup ----------

setup: tools ## Install pinned tools + all dependencies (run once after cloning)
	cd $(WEB_DIR) && pnpm install
	cd $(API_DIR) && go mod download
	@$(MAKE) --no-print-directory hooks
	@echo
	@echo "✓ Setup complete. Run 'make dev' to start."
	@echo "  Tip: run 'eval \"\$$(make env)\"' to use the pinned tools in your shell."

tools: ## Install pinned Go, Node, pnpm and Lefthook into .tools/
	@TOOLS_DIR="$(TOOLS_DIR)" GO_VERSION="$(GO_VERSION)" NODE_VERSION="$(NODE_VERSION)" \
	 PNPM_VERSION="$(PNPM_VERSION)" LEFTHOOK_VERSION="$(LEFTHOOK_VERSION)" \
	 bash infra/scripts/install-tools.sh

hooks: ## Install git hooks (pre-commit, commit-msg, pre-push)
	$(TOOLS_DIR)/bin/lefthook install

hooks-run: ## Run a git hook manually, e.g. make hooks-run HOOK=pre-push
	$(TOOLS_DIR)/bin/lefthook run $(or $(HOOK),pre-commit) --all-files --no-stage-fixed --force

env: ## Print shell exports for the pinned tools (use: eval "$(make env)")
	@echo 'export PATH="$(TOOLS_PATH):$$PATH"'
	@echo 'export GOTOOLCHAIN=local'

## ---------- Development ----------

dev: ## Run web (:3000) and API (:8080) together (the worker is separate: make dev-worker)
	@$(MAKE) -j2 --no-print-directory dev-web dev-api

dev-web: ## Run only the Next.js frontend
	cd $(WEB_DIR) && pnpm dev

dev-api: ## Run only the Go API
	cd $(API_DIR) && go run ./cmd/api

dev-worker: ## Run the background worker (map snapshots, nightly reconcile, chat retention); not part of make dev
	cd $(API_DIR) && go run ./cmd/worker

## ---------- Infrastructure ----------

COMPOSE_FILE := infra/docker/docker-compose.yml
# The root .env (if present) also sets the published ports (POSTGRES_PORT, ...).
COMPOSE := docker compose -f $(COMPOSE_FILE) $(if $(wildcard .env),--env-file .env)

infra-up: ## Start local infra (Postgres, RustFS object storage, Grafana LGTM) via Docker Compose
	$(COMPOSE) up -d --wait

infra-down: ## Stop local infra containers
	$(COMPOSE) down

# Countries the city catalog holds, as comma-separated ISO 3166-1 codes. India only for now.
#   make sync-cities                    # India (the default below)
#   make sync-cities COUNTRIES=IN,NP    # India and Nepal
#   make sync-cities COUNTRIES=         # every country (~160k cities)
# Cities outside the list are removed, or hidden from search if trips use them.
COUNTRIES ?= IN

sync-cities: ## Load or refresh the city catalog (India by default; COUNTRIES=IN,NP or COUNTRIES= for all)
	cd $(API_DIR) && go run ./cmd/sync-cities -countries "$(COUNTRIES)"

## ---------- Build ----------

build: build-web build-api ## Build web and API

build-web: ## Production build of the frontend
	cd $(WEB_DIR) && pnpm build

build-api: ## Build API binaries into apps/api/bin
	cd $(API_DIR) && go build -o bin/ ./cmd/...

## ---------- Quality ----------

lint: lint-web lint-api ## Lint everything

lint-web: ## ESLint + TypeScript typecheck the frontend
	cd $(WEB_DIR) && pnpm lint && pnpm typecheck

lint-api: ## go vet + gofmt check on the API
	cd $(API_DIR) && go vet ./...
	@unformatted=$$(cd $(API_DIR) && gofmt -l .); \
	 if [ -n "$$unformatted" ]; then echo "✗ Not gofmt'd:"; echo "$$unformatted"; exit 1; fi

fmt: ## Auto-format Go code
	cd $(API_DIR) && gofmt -w .

test: test-api ## Run all tests

test-api: ## Run Go tests
	cd $(API_DIR) && go test ./...

test-db: ## Integration-test trips, membership and chat against a scratch Postgres database (needs make infra-up)
	cd $(API_DIR) && set -a && . ../../.env && set +a && go test -tags integration -count=1 -run Integration ./internal/projection/ ./internal/trip/ ./internal/membership/ ./internal/platform/realtime/

test-storage: ## Integration-test object storage against local RustFS (needs make infra-up)
	cd $(API_DIR) && set -a && . ../../.env && set +a && go test -tags integration -count=1 -run Integration ./internal/platform/storage/

## ---------- Cleanup ----------

clean: ## Remove build outputs
	rm -rf $(API_DIR)/bin $(WEB_DIR)/.next

clean-tools: ## Remove the repo-local .tools/ directory
	rm -rf $(TOOLS_DIR)
	@echo "Note: git hooks need .tools/ — run 'make setup' to restore them."
