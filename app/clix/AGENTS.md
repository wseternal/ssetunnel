# Clix — Wails Desktop App

Clix is the Wails v3 desktop application for the ssetunnel client surface. It provides native OS service bindings for agent and connect management, replacing the HTTP bridge with direct Wails RPC calls.

## Status

**Skeleton only.** All `ClientService` methods return `"not implemented"`. The Wails bridge in the frontend exports `null`. The SPA therefore falls back to the HTTP bridge, which has no server in Clix. ADR-005 records this remaining work.

## Build Requirements

- **Wails v3:** The module pins `github.com/wailsapp/wails/v3 v3.1.0`. Install the CLI with `go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0`.
- **`go:embed`:** `build/appicon.png` is embedded in `main.go`. The file must stay in git.
- **Separate module:** Clix has its own `go.mod`. The Taskfile sets `GOWORK=off` for every task. Run tasks from `app/clix` (for example, `task build`).
- **Bindings:** `task generate:bindings` runs `wails3 generate bindings -clean=true -time-type=Date`. The output is `frontend/bindings/`. `task build` runs this step through `build:frontend`.
- **Frontend:** `build:frontend` builds the shared SPA at `../../frontend/client`. The root module package `frontend/client` embeds that bundle.

## Key Files

| File | Purpose |
|------|---------|
| `main.go` | Wails app definition, `ClientService` stub methods, `OnShutdown` hook |
| `build/appicon.png` | Application icon (embedded via `go:embed`) |
| `build/config.yml` | Wails build and dev configuration |
| `build/darwin/` | macOS `Info.plist`, `Info.dev.plist`, `icons.icns` |
| `build/windows/` | Windows `info.json`, `wails.exe.manifest`, `icon.ico` |
| `frontend/bindings/` | Generated Wails bindings (do not edit) |
| `Taskfile.yml` | Hand-maintained Wails app task surface, modeled on `githubx/Taskfile.yml` |

## Tasks

Run `task --list-all` in `app/clix` to see the task surface. The main tasks are:

- `task build` builds the host binary at `bin/clix`.
- `task package` builds and signs the macOS `.app` bundle.
- `task run` runs the app from a signed `.dev.app` bundle on macOS.
- `task release` writes the host release artifact to `dist/`.
- `task check` runs `go vet` and the race-enabled Go tests.
- `task sign:cert` provisions the local `MyLocalCodeSign` identity once.
- `task generate:bindings` and `task generate:icons` regenerate generated assets.

## Excluded from Release

Clix is **not** included in `release.yml` or CI builds. It is committed for development only. The release matrix builds `cmd/ssetunnel` and `cmd/server` only.