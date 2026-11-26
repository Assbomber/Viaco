## Summary

<!-- What does this PR change, and why? One or two sentences. -->

Closes #<!-- issue number -->

## Type of change

- [ ] 🐛 Bug fix
- [ ] ✨ New feature
- [ ] ♻️ Refactor (no behaviour change)
- [ ] 🎨 UI / styling
- [ ] 🗄️ Database / migration
- [ ] 🔧 Tooling, CI or config
- [ ] 📝 Documentation

## Area

- [ ] Web (`apps/web`)
- [ ] API (`apps/api`)
- [ ] API spec (`api-spec/`)
- [ ] Infra / tooling (`infra/`, `Makefile`, `.github/`)

## What changed

<!-- Bullet the key changes so reviewers know where to look. -->

-

## How to test

<!-- Steps a reviewer can follow to verify this locally. -->

1. `make setup && make dev`
2.

## Screenshots / recordings

<!-- Required for UI changes: before and after. Delete this section if not applicable. -->

| Before | After |
|--------|-------|
|        |       |

## Checklist

- [ ] `make lint test build` passes locally
- [ ] I tested the change myself (not just "it compiles")
- [ ] Tests added or updated where it makes sense
- [ ] Docs updated (README, `api-spec/`, comments) if behaviour or setup changed
- [ ] DB migrations include a matching `down` migration
- [ ] No secrets, tokens or `.env` files committed
- [ ] Lockfiles are committed if dependencies changed (`apps/web/pnpm-lock.yaml`, `apps/api/go.sum`)

## Notes for reviewers

<!-- Anything tricky, follow-ups, or decisions you'd like feedback on. Delete if none. -->
