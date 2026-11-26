#!/usr/bin/env bash
# Installs pinned versions of Go, Node.js, pnpm and Lefthook into a repo-local tools dir.
# Called by `make tools` / `make setup` — versions come from the Makefile.
#
# Required env: TOOLS_DIR, GO_VERSION, NODE_VERSION, PNPM_VERSION, LEFTHOOK_VERSION
# Requires only: bash, curl, tar, and shasum or sha256sum (preinstalled on macOS/Linux).

set -euo pipefail

: "${TOOLS_DIR:?}" "${GO_VERSION:?}" "${NODE_VERSION:?}" "${PNPM_VERSION:?}" "${LEFTHOOK_VERSION:?}"

# ---------- platform detection ----------
case "$(uname -s)" in
  Darwin) OS=darwin; LH_OS=MacOS ;;
  Linux)  OS=linux;  LH_OS=Linux ;;
  *) echo "✗ Unsupported OS: $(uname -s). On Windows, use WSL." >&2; exit 1 ;;
esac

case "$(uname -m)" in
  arm64|aarch64) GO_ARCH=arm64; NODE_ARCH=arm64; LH_ARCH=arm64 ;;
  x86_64|amd64)  GO_ARCH=amd64; NODE_ARCH=x64;   LH_ARCH=x86_64 ;;
  *) echo "✗ Unsupported CPU architecture: $(uname -m)" >&2; exit 1 ;;
esac

if command -v sha256sum >/dev/null; then
  sha256() { sha256sum "$1" | awk '{print $1}'; }
else
  sha256() { shasum -a 256 "$1" | awk '{print $1}'; }
fi

verify() { # verify <file> <expected-sha256>
  local actual; actual="$(sha256 "$1")"
  if [ "$actual" != "$2" ]; then
    echo "✗ Checksum mismatch for $(basename "$1")" >&2
    echo "  expected $2" >&2
    echo "  actual   $actual" >&2
    exit 1
  fi
}

mkdir -p "$TOOLS_DIR"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# ---------- Go ----------
install_go() {
  local bin="$TOOLS_DIR/go/bin/go"
  if [ -x "$bin" ] && [ "$(GOTOOLCHAIN=local "$bin" env GOVERSION)" = "go${GO_VERSION}" ]; then
    echo "✓ go ${GO_VERSION} (already installed)"; return
  fi
  local file="go${GO_VERSION}.${OS}-${GO_ARCH}.tar.gz"
  local url="https://dl.google.com/go/$file"
  echo "↓ Installing go ${GO_VERSION} (${OS}/${GO_ARCH})…"
  curl -fsSL "$url" -o "$TMP/$file"
  verify "$TMP/$file" "$(curl -fsSL "$url.sha256" | awk '{print $1}')"
  rm -rf "$TOOLS_DIR/go"
  tar -xzf "$TMP/$file" -C "$TOOLS_DIR"
  echo "✓ go ${GO_VERSION}"
}

# ---------- Node.js ----------
install_node() {
  local bin="$TOOLS_DIR/node/bin/node"
  if [ -x "$bin" ] && [ "$("$bin" -v)" = "v${NODE_VERSION}" ]; then
    echo "✓ node ${NODE_VERSION} (already installed)"; return
  fi
  local name="node-v${NODE_VERSION}-${OS}-${NODE_ARCH}"
  local base="https://nodejs.org/dist/v${NODE_VERSION}"
  echo "↓ Installing node ${NODE_VERSION} (${OS}/${NODE_ARCH})…"
  curl -fsSL "$base/$name.tar.gz" -o "$TMP/$name.tar.gz"
  verify "$TMP/$name.tar.gz" "$(curl -fsSL "$base/SHASUMS256.txt" | awk -v f="$name.tar.gz" '$2==f {print $1}')"
  tar -xzf "$TMP/$name.tar.gz" -C "$TMP"
  rm -rf "$TOOLS_DIR/node"
  mv "$TMP/$name" "$TOOLS_DIR/node"
  echo "✓ node ${NODE_VERSION}"
}

# ---------- pnpm (installed with the pinned Node's npm) ----------
install_pnpm() {
  local bin="$TOOLS_DIR/pnpm/bin/pnpm"
  if [ -x "$bin" ] && [ "$(PATH="$TOOLS_DIR/node/bin:$PATH" "$bin" -v)" = "${PNPM_VERSION}" ]; then
    echo "✓ pnpm ${PNPM_VERSION} (already installed)"; return
  fi
  echo "↓ Installing pnpm ${PNPM_VERSION}…"
  rm -rf "$TOOLS_DIR/pnpm"
  PATH="$TOOLS_DIR/node/bin:$PATH" npm install --global --silent --no-fund --no-audit \
    --prefix "$TOOLS_DIR/pnpm" "pnpm@${PNPM_VERSION}"
  echo "✓ pnpm ${PNPM_VERSION}"
}

# ---------- Lefthook (git hooks runner) ----------
install_lefthook() {
  local bin="$TOOLS_DIR/bin/lefthook"
  if [ -x "$bin" ] && [ "$("$bin" version)" = "${LEFTHOOK_VERSION}" ]; then
    echo "✓ lefthook ${LEFTHOOK_VERSION} (already installed)"; return
  fi
  local file="lefthook_${LEFTHOOK_VERSION}_${LH_OS}_${LH_ARCH}"
  local base="https://github.com/evilmartians/lefthook/releases/download/v${LEFTHOOK_VERSION}"
  echo "↓ Installing lefthook ${LEFTHOOK_VERSION} (${LH_OS}/${LH_ARCH})…"
  curl -fsSL "$base/$file" -o "$TMP/$file"
  verify "$TMP/$file" "$(curl -fsSL "$base/lefthook_checksums.txt" | awk -v f="$file" '$2==f {print $1}')"
  mkdir -p "$TOOLS_DIR/bin"
  install -m 0755 "$TMP/$file" "$bin"
  echo "✓ lefthook ${LEFTHOOK_VERSION}"
}

install_go
install_node
install_pnpm
install_lefthook

# ---------- final check: fail loudly if anything is off ----------
check() { # check <name> <actual> <expected>
  if [ "$2" != "$3" ]; then echo "✗ $1: expected $3, got ${2:-nothing}" >&2; exit 1; fi
}
export PATH="$TOOLS_DIR/bin:$TOOLS_DIR/go/bin:$TOOLS_DIR/node/bin:$TOOLS_DIR/pnpm/bin:$PATH"
check go       "$(GOTOOLCHAIN=local go env GOVERSION)" "go${GO_VERSION}"
check node     "$(node -v)"                            "v${NODE_VERSION}"
check pnpm     "$(pnpm -v)"                            "${PNPM_VERSION}"
check lefthook "$(lefthook version)"                   "${LEFTHOOK_VERSION}"
