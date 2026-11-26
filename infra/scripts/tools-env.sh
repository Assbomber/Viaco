# Sourced by Lefthook (see `rc:` in lefthook.yml) before every git hook,
# so hooks use the pinned tools in .tools/ even outside `make`.
ROOT="$(git rev-parse --show-toplevel)"
export PATH="$ROOT/.tools/bin:$ROOT/.tools/go/bin:$ROOT/.tools/node/bin:$ROOT/.tools/pnpm/bin:$PATH"
export GOTOOLCHAIN=local
