# Client Commands

Client-side command workflows shared by `cmd/cli` and the legacy `cmd/ssetunnel` wrapper. Deliberately separate from `internal/command` so `cmd/server` imports only server-side code.

## Commands

- `RunLogin` — interactive username/password (+TOTP/recovery) login via `clientapp.Login`; warns when the tunnel URL cannot be derived from the console URL.
- `RunAgent` / `RunConnect` — flag parsing + clamping, then `clientapp.RunAgent` / `RunConnect`. Agent installs the SIGHUP placeholder; both accept the deprecated `--base` flag with a warning.
- `RunProbe` — delegates to `internal/probe`.
- `RunModule` — module lifecycle (install/start/stop/restart/status/remove/list) over `agentmod.Registry`. `BinaryName` (default `ssetunnel`, set to `cli` by `cmd/cli`) parameterizes all help text.
- `RunConsole` — reads the live console module surface (`list-agents`, `list-modules`, `schema`, `openapi`, `call`, `default-agent`) through `clientapp.ConsoleClient`; `help` prints usage. Flags and positionals may appear in any order; one positional means the module ID. With no agent argument, the command uses the agent stored by `default-agent`, then infers one only when exactly one is connected; both announcements go to stderr. `default-agent` prints the stored ID alone on stdout, sets it with one positional, and clears it with `--unset`; it trims and validates the ID (non-empty, no control characters), and reads or writes the session file through `clientapp.ConsoleDefaultAgent` / `SetConsoleDefaultAgent` without resolving a token, so an expired session or an unreachable console cannot block it. Output is table, JSON, or raw body; `call` exits non-zero on a non-2xx answer. A 401 from the invoke route keeps its own status and does not add the session hint. Status errors show the path without query values. Local body and header errors fail before the console client starts.
- `RunUI` — starts `internal/clientserver` on a loopback address, prints the authenticated URL, opens the browser (best-effort, platform-specific `openBrowser`).
- `CompletionSpec` — `completion.go`, the completion tree for the client binary. Module lifecycle verbs complete installed module IDs through `agentmod.InstalledModuleIDs`, a read-only helper that never creates the data directory.
- `BuildRunFn` — service run closures for agent/connect; strips `--service-user` defensively.

## Rules

* All workflows delegate to `internal/clientapp`; no transport or session logic here.
* `openBrowser` runs the child with `Run()` in a goroutine so the child is reaped (no zombie for the UI process lifetime).
* Service commands go through `internal/command.DispatchServiceAction`; this package only supplies the run closures.
* A new client flag or subcommand must appear in `completion.go`. Otherwise completion quietly misses it. Deprecated flags such as `--base` stay out on purpose.