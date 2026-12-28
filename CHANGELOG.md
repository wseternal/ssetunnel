# Changelog

## [1.18.0](https://github.com/wseternal/ssetunnel/compare/v1.17.0...v1.18.0) (2026-12-28)


### Features

* **cli-ui:** add shared Cloud Shell and Remote Desktop pages ([#112](https://github.com/wseternal/ssetunnel/issues/112)) ([918bbc6](https://github.com/wseternal/ssetunnel/commit/918bbc6264447a7c56a067b26efb16fd34b9656f))


### Bug Fixes

* **cli-ui:** keep long-running agents visible via a status heartbeat ([#114](https://github.com/wseternal/ssetunnel/issues/114)) ([c19b710](https://github.com/wseternal/ssetunnel/commit/c19b710c7d672393beaf68a666bd3db617955e11))

## [1.17.0](https://github.com/wseternal/ssetunnel/compare/v1.16.0...v1.17.0) (2026-12-15)


### Features

* **console:** store a default agent for CLI console commands ([#109](https://github.com/wseternal/ssetunnel/issues/109)) ([e466e00](https://github.com/wseternal/ssetunnel/commit/e466e006e7bc6198359b020c5f0efe6b16410bbf))


### Bug Fixes

* **console:** keep meta shortcuts from opening the command palette ([#110](https://github.com/wseternal/ssetunnel/issues/110)) ([a4cb3d0](https://github.com/wseternal/ssetunnel/commit/a4cb3d0a7625e910b7cbc49a91e28cbd643cec27))
* **console:** serve the bare console prefix instead of redirecting ([#107](https://github.com/wseternal/ssetunnel/issues/107)) ([1791d39](https://github.com/wseternal/ssetunnel/commit/1791d397c78991641359feed19e8d01927c7f71c))

## [1.16.0](https://github.com/wseternal/ssetunnel/compare/v1.15.0...v1.16.0) (2026-12-01)


### Features

* **cli:** add console module commands ([#105](https://github.com/wseternal/ssetunnel/issues/105)) ([ef4ed33](https://github.com/wseternal/ssetunnel/commit/ef4ed33587dfc82933957168e9c60a90258f8f8c))
* **cli:** add shell completion for cli and server ([#106](https://github.com/wseternal/ssetunnel/issues/106)) ([7b0c531](https://github.com/wseternal/ssetunnel/commit/7b0c53182fd24c344063f5580a031565cca80396))
* **modules:** agent-owned module API with console and cli ui parity ([#100](https://github.com/wseternal/ssetunnel/issues/100)) ([c408dc7](https://github.com/wseternal/ssetunnel/commit/c408dc7acc76591561dc5981b7a96a72174f0b13))
* **modules:** store ai-automation-proxy attachments in the object store ([#103](https://github.com/wseternal/ssetunnel/issues/103)) ([3bc941f](https://github.com/wseternal/ssetunnel/commit/3bc941f79d56bc76e59c124cdc477123cc0b7aa3))
* **sdk:** module object store contract and chunk codec ([#102](https://github.com/wseternal/ssetunnel/issues/102)) ([8935c2b](https://github.com/wseternal/ssetunnel/commit/8935c2b3f6e8257a95194528131e648f4f634c28))


### Bug Fixes

* **modules:** reject ai-automation-proxy submits without a connected client ([#104](https://github.com/wseternal/ssetunnel/issues/104)) ([d19625c](https://github.com/wseternal/ssetunnel/commit/d19625ce54697232a0035fe71c2ff0c82e9ecca4))

## [1.15.0](https://github.com/wseternal/ssetunnel/compare/v1.14.0...v1.15.0) (2026-11-22)


### Features

* ai automation proxy and data storage api ([#98](https://github.com/wseternal/ssetunnel/issues/98)) ([4dee56c](https://github.com/wseternal/ssetunnel/commit/4dee56ca65cd4c294fca638436b9f70be1784591))


### Bug Fixes

* detect externally running agents in cli ui ([#96](https://github.com/wseternal/ssetunnel/issues/96)) ([71baa8f](https://github.com/wseternal/ssetunnel/commit/71baa8f9b02523279aee0f5806f58cccfa411560))
* **server:** add version subcommand ([#97](https://github.com/wseternal/ssetunnel/issues/97)) ([201eaf7](https://github.com/wseternal/ssetunnel/commit/201eaf7952aac56d077a48c1a5fe1762d0508e3f))
* show service actions in --help for server, agent, and connect ([#95](https://github.com/wseternal/ssetunnel/issues/95)) ([1227e52](https://github.com/wseternal/ssetunnel/commit/1227e52235c6603eed6ea4ff493fec8ee50cb167))
* support scan, install and load builtin modules ([#99](https://github.com/wseternal/ssetunnel/issues/99)) ([a51a4c7](https://github.com/wseternal/ssetunnel/commit/a51a4c77e248a13cb5f2b8b848f4384f644e1e51))
* tweak sign to wrap the `cli` bin ([6a255d3](https://github.com/wseternal/ssetunnel/commit/6a255d3f3c91ebc0ed3bb6dc41a1c2283c71ccbe))
* tweaks on sse and console paths ([#92](https://github.com/wseternal/ssetunnel/issues/92)) ([7bb35e2](https://github.com/wseternal/ssetunnel/commit/7bb35e2fbbb33c767f92834ba3b5c8102d3d3c6c))

## [1.14.0](https://github.com/wseternal/ssetunnel/compare/v1.13.1...v1.14.0) (2026-11-07)


### Features

* agent module registry ([#85](https://github.com/wseternal/ssetunnel/issues/85)) ([316b6cb](https://github.com/wseternal/ssetunnel/commit/316b6cb82ebc16b5852479384abddcc15d672026))

## [Unreleased]

### Features

* **client surfaces:** product split into `server`, `cli`, legacy `ssetunnel`, and a Wails `clix` skeleton (ADR-005)
  - Shared workflow packages: `internal/command`, `internal/clicommand`, `internal/clientapp`
  - `cli ui`: secured loopback browser UI (launch-secret auth, agent/connect lifecycle, login with saved-session dropdowns)
  - Client SPA (`frontend/client`) embedded in its own Go package; server binaries no longer carry client assets
  - Release workflow builds all three binaries and both frontends
* **modules:** agent module registry with pluggable HTTP services
  - Provider SDK (`sdk/provider.go`) for module authors with `http.Handler` interface
  - Consumer SDK (`sdk/discovery.go`) for service discovery and invocation
  - Catalog snapshots via control stream (start/chunk/commit with SHA-256 verification)
  - Reverse-opened invocation streams (server sends `module_open`, agent opens reverse yamux stream)
  - Secure IPC with owner-only Unix sockets and random credential authentication
  - Console "Modules" tab for discovery and OpenAPI inspection
  - Trusted UI package store with digest-keyed caching (8 MiB per asset, 64 MiB bounded cache)
  - Per-agent metrics collection (invocations, pending opens, errors, bytes)
  - Process supervisor with exponential backoff (500 ms → 30 s cap)
  - Package validation with symlink traversal protection
* **modules:** agent-owned module API (ADR-007)
  - The agent serves the console module contract on an ephemeral `127.0.0.1` port: discovery, metadata, OpenAPI, operation models, invocation (both route forms), UI descriptors, and digest-verified UI assets, with no console session or tunnel in the path
  - `cli ui` gains a Modules page driven by `frontend/shared/modules`, the same components the console now uses
  - `internal/moduleapi` owns the shared HTTP policy: `POST` + `X-SSET-Method-Override: TRACE` as the only method override, preflight detection that requires `Access-Control-Request-Method`, query preservation, credential/hop/forwarding stripping, response-header allowlist, 32 KiB incremental copying, and declared-asset size/digest checks
  - `sdk.ManifestInfo.ui_descriptors` lets module packages declare their UI assets, and the agent scan persists them

### Fixes

* **modules:** short module responses were buffered whole by `io.Copy` and lost incremental delivery on every surface; they now stream through `moduleapi.CopyStream`
* **agent:** the module IPC register callback overwrote a scanned installed package with a placeholder record, so a module restart lost its executable and package directory
* **console:** provider UI assets were requested at the URL path rather than the matched operation path, turning a module 404 into a 502
* **modules:** `X-Correlation-ID` was missing from the response-header allowlist, so the client proxy dropped it

* **clientserver:** agent restart no longer deadlocks the UI server (per-run lifecycle structs); concurrent stop/start can no longer orphan an agent; shutdown drains HTTP before runtime teardown
* **server:** installed OS services now parse all flags (`server start` previously dropped every flag and ran with defaults)
* **clientserver:** loopback-only bind enforced; IPv6 Host parsing fixed; contract security headers on every response class; immutable hashed assets
* **clientapp:** login/TOTP requests bounded (15 s) with context propagation and SSRF-validated console URLs; failed connect starts release their local port; agent module IPC/supervisor torn down on exit
* **ui:** logout stops owned runtimes; runtime errors visible in the UI; Start works with saved sessions; tab switches preserve config
* **ci:** release workflow installs bun before building frontends

### Breaking Changes

* **login console URL validation** — `login` (all surfaces) now applies the
  same SSRF rule as session refresh: plain `http://` console URLs are
  accepted only for loopback hosts (`localhost`, `127.0.0.1`, `::1`).
  LAN dev setups like `http://192.168.1.5:8081` must use HTTPS or a
  loopback port-forward.
* **remove --base flag and /console path prefix** — all routes are now
  root-relative (`/events`, `/api/v1/...` instead of `/console/api/v1/...`).
  Path prefixing is delegated to the reverse proxy (e.g. Caddy `handle_path`).
  The flag is removed from `server`, `agent`, `connect` and `probe`. It is still
  *accepted and ignored* with a deprecation warning, because a package upgrade
  does not rewrite an installed unit file and rejecting the flag would put
  existing services into a restart loop; strip it from your units and from
  `~/.ssetunnel/*.args` at leisure.
* **internal path plumbing removed** — `transport.Config.BasePath`,
  `agent.Agent.BasePath` and `probe.Config.BasePath` are gone, `connect.NewClient`
  drops from 5 to 4 arguments, and the `WithBase` variants of the server
  constructors (`NewServerWithBase`, `NewServerWithRegistryAndBase`) are removed;
  use `NewServer` or `NewServerWithRegistry`. These live under `internal/`, so
  they were never importable from outside the module.
* **`sdk.NewConsumer(serverURL)` changed semantics, not signature** — the URL must
  now be the console server (typically `:8081`) with no `/console` prefix. Existing
  callers get runtime 404s rather than a compile error.
* **the `/console` → `/console/` redirect is gone** — the console frontend is
  built with `base: '/console'` (defined in `vite.config.ts`). The server's
  `--console-prefix` flag (default `/console`) strips the prefix via
  `http.StripPrefix`, so direct access works without a reverse proxy.
  Behind a proxy that already strips, pass `--console-prefix=""`.

### Changes

* **console frontend is a standard Vite build** — `vite-plugin-singlefile` is
  replaced by ordinary multi-file output (`index.html` plus content-hashed
  `assets/`), committed so `go:embed` can bake it in. Hashed assets are served by
  a dedicated handler with `Cache-Control: immutable`, ETag validation and Range
  support instead of the `no-store` the SPA server applied to everything. CI now
  rebuilds the bundle and fails on any drift against `src/`.

## [1.13.1](https://github.com/wseternal/ssetunnel/compare/v1.13.0...v1.13.1) (2026-11-01)


### Bug Fixes

* **agent:** make getStreamID and verboseTrace available on Windows ([b3751fb](https://github.com/wseternal/ssetunnel/commit/b3751fb58d945272308c21eecffaf839792545a8))

## [1.13.0](https://github.com/wseternal/ssetunnel/compare/v1.12.0...v1.13.0) (2026-11-01)


### Features

* separate control and data channels on yamux ([#82](https://github.com/wseternal/ssetunnel/issues/82)) ([6c7acd6](https://github.com/wseternal/ssetunnel/commit/6c7acd6ab5f0dd18553b1c47db0daebae40ec255))


### Bug Fixes

* **console:** fix SSE parser to emit only terminated frames ([#79](https://github.com/wseternal/ssetunnel/issues/79)) ([693b5df](https://github.com/wseternal/ssetunnel/commit/693b5df57453ac2be35de4e145a9b5a017dd93e9))
* **shell:** resolve cloud shell freeze on vim with large files ([#81](https://github.com/wseternal/ssetunnel/issues/81)) ([cd66071](https://github.com/wseternal/ssetunnel/commit/cd6607160b98c32f9643c8b73ed275e64682d4e8))
* the `vim .zprofile` hange issue in cloud shell ([#83](https://github.com/wseternal/ssetunnel/issues/83)) ([4df92b7](https://github.com/wseternal/ssetunnel/commit/4df92b762d126a0779059f5fb9241411ccf110ab))

## [1.12.0](https://github.com/wseternal/ssetunnel/compare/v1.11.0...v1.12.0) (2026-10-08)


### Features

* **remoteapp:** adjustable streaming FPS with live display and slider ([#72](https://github.com/wseternal/ssetunnel/issues/72)) ([1d1716d](https://github.com/wseternal/ssetunnel/commit/1d1716d7ecbb64ede48672dbfd5a322fc50e1290))


### Bug Fixes

* add transient capture backoff and diagnostic logging for display unavailable ([#74](https://github.com/wseternal/ssetunnel/issues/74)) ([3a3507f](https://github.com/wseternal/ssetunnel/commit/3a3507f66303a22ad6bc8a86a9bddcc8597faec5))
* **console:** send shell input immediately instead of batching via rAF ([#78](https://github.com/wseternal/ssetunnel/issues/78)) ([6dacfd7](https://github.com/wseternal/ssetunnel/commit/6dacfd7a934bfcaba296bb0892dcf19b9b001562))
* display queue length beside FPS in remote desktop header ([#76](https://github.com/wseternal/ssetunnel/issues/76)) ([9ba98cd](https://github.com/wseternal/ssetunnel/commit/9ba98cde877d02b0e1d3cda405bb6b5403756961))
* remove transient circuit breaker so capture retries indefinitely on display-unavailable errors ([#77](https://github.com/wseternal/ssetunnel/issues/77)) ([866cd04](https://github.com/wseternal/ssetunnel/commit/866cd04e71e2e846351ce2f6a7838861768848d9))
* streaming fps tweak ([#75](https://github.com/wseternal/ssetunnel/issues/75)) ([bf39598](https://github.com/wseternal/ssetunnel/commit/bf39598a906305792620c1ac9a6372fa1799545c))

## [1.11.0](https://github.com/wseternal/ssetunnel/compare/v1.10.0...v1.11.0) (2026-09-15)


### Features

* remote app streaming using webp ([#71](https://github.com/wseternal/ssetunnel/issues/71)) ([6014b7d](https://github.com/wseternal/ssetunnel/commit/6014b7d8f45e443ca3cf79d67eb4df955ee87dd2))


### Bug Fixes

* **console:** batch shell input via rAF and detect HTTP errors ([#67](https://github.com/wseternal/ssetunnel/issues/67)) ([2fcc0c5](https://github.com/wseternal/ssetunnel/commit/2fcc0c535256aeda73b40f5deb651d343d5b3c72))
* **console:** remove Google Fonts link to fix startup in China ([#65](https://github.com/wseternal/ssetunnel/issues/65)) ([1552b5e](https://github.com/wseternal/ssetunnel/commit/1552b5eec7f71b8dd723e336987ac1bf382fbb1d))
* **frontend:** use meta key tap gesture to avoid conflict with system shortcuts ([#70](https://github.com/wseternal/ssetunnel/issues/70)) ([6c6654b](https://github.com/wseternal/ssetunnel/commit/6c6654b2dc40a076cbf243fda465cd50ec615e81))
* **remoteapp:** prioritize force capture and add refresh tooltip ([#68](https://github.com/wseternal/ssetunnel/issues/68)) ([ac2c5f1](https://github.com/wseternal/ssetunnel/commit/ac2c5f120752fcebae599e8b8f229f6681387343))

## [1.10.0](https://github.com/wseternal/ssetunnel/compare/v1.9.0...v1.10.0) (2026-09-05)


### Features

* **remoteapp:** add command palette with meta key trigger and refresh screenshot ([#61](https://github.com/wseternal/ssetunnel/issues/61)) ([7269082](https://github.com/wseternal/ssetunnel/commit/7269082edb5ea400dcce16f1bea5edb1a7cce5ad))


### Bug Fixes

* **console:** fix meta key not working in cloud shell when xterm has … ([#64](https://github.com/wseternal/ssetunnel/issues/64)) ([17b230d](https://github.com/wseternal/ssetunnel/commit/17b230d4378c961c2a0dd2522fbb8a1707da0b3c))
* **console:** fix TDZ error by moving handleShellPaletteAction after its dependencies ([#63](https://github.com/wseternal/ssetunnel/issues/63)) ([ecaa324](https://github.com/wseternal/ssetunnel/commit/ecaa324bdfc3c0e2d72cabbd422a76144c95ef50))
* **remoteapp:** add log when refresh_screenshot received at proxy ([7269082](https://github.com/wseternal/ssetunnel/commit/7269082edb5ea400dcce16f1bea5edb1a7cce5ad))
* **remoteapp:** add refresh_screenshot no-op case in DispatchInput ([7269082](https://github.com/wseternal/ssetunnel/commit/7269082edb5ea400dcce16f1bea5edb1a7cce5ad))

## [1.9.0](https://github.com/wseternal/ssetunnel/compare/v1.8.0...v1.9.0) (2026-09-02)


### Features

* add service commands (start/stop/restart/status/uninstall) for connect sub-command ([#59](https://github.com/wseternal/ssetunnel/issues/59)) ([46e1c59](https://github.com/wseternal/ssetunnel/commit/46e1c596ddabc240dac78eadb4429d97fcd3c351))
* **frontend:** add duration selector and manual refresh to metrics page ([#60](https://github.com/wseternal/ssetunnel/issues/60)) ([97f29f0](https://github.com/wseternal/ssetunnel/commit/97f29f002183d9da7e16d56dff83f093000de529))


### Bug Fixes

* add solarized light theme support for cloud shell terminal ([#56](https://github.com/wseternal/ssetunnel/issues/56)) ([ed360b4](https://github.com/wseternal/ssetunnel/commit/ed360b484df43c9c888236a8a46ea0df99b5f43c))
* remove black border in solarized light theme, default to solarized light ([#58](https://github.com/wseternal/ssetunnel/issues/58)) ([e124e1d](https://github.com/wseternal/ssetunnel/commit/e124e1d3d27ecbb6f14f052b6f659f69699fdc24))

## [1.8.0](https://github.com/wseternal/ssetunnel/compare/v1.7.1...v1.8.0) (2026-08-31)


### Features

* **auth:** add transparent session token refresh mechanism ([#55](https://github.com/wseternal/ssetunnel/issues/55)) ([a64433f](https://github.com/wseternal/ssetunnel/commit/a64433fecb175619ba85c3cfa0eff3b6770f9c0e))


### Bug Fixes

* stable sort order by agent_id for console API responses ([#53](https://github.com/wseternal/ssetunnel/issues/53)) ([eeb675e](https://github.com/wseternal/ssetunnel/commit/eeb675eb1e832856100d28edcd953f6a553e790d))

## [1.7.1](https://github.com/wseternal/ssetunnel/compare/v1.7.0...v1.7.1) (2026-08-13)


### Bug Fixes

* **console:** improve cloud shell UX - non-focusable buttons, fullscreen, auto-disconnect on exit ([#50](https://github.com/wseternal/ssetunnel/issues/50)) ([5ab2d0e](https://github.com/wseternal/ssetunnel/commit/5ab2d0e1929d7a3f6448af38b9c89f4afbc9491f))
* task to sign the app bundle ([#52](https://github.com/wseternal/ssetunnel/issues/52)) ([b6af907](https://github.com/wseternal/ssetunnel/commit/b6af9072502c56d9a7b1e5a4901795f78b6636ca))

## [1.7.0](https://github.com/wseternal/ssetunnel/compare/v1.6.3...v1.7.0) (2026-08-12)


### Features

* **server:** add persistent cloud shell sessions with reattach support ([#47](https://github.com/wseternal/ssetunnel/issues/47)) ([d21acd5](https://github.com/wseternal/ssetunnel/commit/d21acd572c7630502b23efd68e4e8702cca5cf7f))


### Bug Fixes

* **remoteapp:** improve screenshot text clarity at default zoom ([#49](https://github.com/wseternal/ssetunnel/issues/49)) ([584f352](https://github.com/wseternal/ssetunnel/commit/584f3526c005f71670573d557693d32a17a6ead4))
* **server,console:** fix shell tab switch blank page and scrollback restore ([8d2a1bf](https://github.com/wseternal/ssetunnel/commit/8d2a1bfa08e6199373c29bc0603b07be11fafa97))
* **server:** move lastActivity update inside mutex to prevent data race ([dca9c1c](https://github.com/wseternal/ssetunnel/commit/dca9c1c4f8a9956b825cf839c20fe148b74398dc))

## [1.6.3](https://github.com/wseternal/ssetunnel/compare/v1.6.2...v1.6.3) (2026-08-10)


### Bug Fixes

* **console:** minor fixes to session id and remote desktop screenshot cache ([#45](https://github.com/wseternal/ssetunnel/issues/45)) ([683c985](https://github.com/wseternal/ssetunnel/commit/683c985aea397f2a8abece17e49a748bfae0cd45))

## [1.6.2](https://github.com/wseternal/ssetunnel/compare/v1.6.1...v1.6.2) (2026-08-08)


### Bug Fixes

* **agent:** invoke cloud shell as login shell to source .zprofile/.profile ([e16b792](https://github.com/wseternal/ssetunnel/commit/e16b7924f09e7c7b3bc94f0cbb735b2e9c1e36f0))

## [1.6.1](https://github.com/wseternal/ssetunnel/compare/v1.6.0...v1.6.1) (2026-08-07)


### Bug Fixes

* add code signing tasks to Taskfile.yml ([f1fdb23](https://github.com/wseternal/ssetunnel/commit/f1fdb23665129ee649c61315415e3d5e4e6183e8))
* address multi-agent-review findings for remoteapp UX ([dbc1098](https://github.com/wseternal/ssetunnel/commit/dbc109881c0629dd77e0e1ce3e8ca03a1e94d639))
* magnifier and handle display-off gracefully ([#42](https://github.com/wseternal/ssetunnel/issues/42)) ([3800793](https://github.com/wseternal/ssetunnel/commit/38007939fd884c1b5a5aa28e664c2a65572b314f))
* remoteapp fullscreen button event propagation + tooltip overlap ([3565f07](https://github.com/wseternal/ssetunnel/commit/3565f07cef326aa3e0c44e20b71919a7943b5d41))
* remoteapp UX — fullscreen toggle + mouse coord accuracy ([3565f07](https://github.com/wseternal/ssetunnel/commit/3565f07cef326aa3e0c44e20b71919a7943b5d41))
* **remoteapp:** exclude robotgo-dependent files from purego builds ([#43](https://github.com/wseternal/ssetunnel/issues/43)) ([f0c0c25](https://github.com/wseternal/ssetunnel/commit/f0c0c251d1054cec6c7ce186aef089442024c0a1))

## [1.6.0](https://github.com/wseternal/ssetunnel/compare/v1.5.0...v1.6.0) (2026-08-06)


### Features

* **remoteapp:** input ack + deferred capture for live UX feedback ([#39](https://github.com/wseternal/ssetunnel/issues/39)) ([61947ff](https://github.com/wseternal/ssetunnel/commit/61947ff53e8253b1cddcab4c29a710a62248e907))

## [1.5.0](https://github.com/wseternal/ssetunnel/compare/v1.4.0...v1.5.0) (2026-08-06)


### Features

* **remoteapp:** smart screenshot capture with signal-driven model ([#37](https://github.com/wseternal/ssetunnel/issues/37)) ([a9ea99b](https://github.com/wseternal/ssetunnel/commit/a9ea99ba3ff6cc94d94a627a9d7a8ed2af99ee23))

## [1.4.0](https://github.com/wseternal/ssetunnel/compare/v1.3.1...v1.4.0) (2026-08-06)


### Features

* **remoteapp:** add real-time activity log for remote desktop sessions ([#35](https://github.com/wseternal/ssetunnel/issues/35)) ([fbe00c1](https://github.com/wseternal/ssetunnel/commit/fbe00c17c0e6dcec2a5ac01999c0fba3855536ce))

## [1.3.1](https://github.com/wseternal/ssetunnel/compare/v1.3.0...v1.3.1) (2026-08-05)


### Bug Fixes

* **metrics:** pre-create metrics directory before opening BadgerDB ([#33](https://github.com/wseternal/ssetunnel/issues/33)) ([5433c85](https://github.com/wseternal/ssetunnel/commit/5433c854efc83cdc87e2905e8562303dde22cf38))

## [1.3.0](https://github.com/wseternal/ssetunnel/compare/v1.2.0...v1.3.0) (2026-08-05)


### Features

* add uninstall service action for server and agent ([#31](https://github.com/wseternal/ssetunnel/issues/31)) ([07bfc86](https://github.com/wseternal/ssetunnel/commit/07bfc86576e61afff9a35fa2a8018fd0a6eaac0b))

## [1.2.0](https://github.com/wseternal/ssetunnel/compare/v1.1.1...v1.2.0) (2026-08-05)


### Features

* **console:** display network diagnostics on remote desktop panel ([#30](https://github.com/wseternal/ssetunnel/issues/30)) ([6b82e87](https://github.com/wseternal/ssetunnel/commit/6b82e8787472c8b9376cbad62bb2ddfd44b70cd3))


### Bug Fixes

* **service:** persist runtime flags so bare start reuses previous args ([#28](https://github.com/wseternal/ssetunnel/issues/28)) ([3dcc3e0](https://github.com/wseternal/ssetunnel/commit/3dcc3e041ae6865befc30e0b64c4b549027f01df))

## [1.1.1](https://github.com/wseternal/ssetunnel/compare/v1.1.0...v1.1.1) (2026-08-04)


### Bug Fixes

* exclude release-please branches from CI ([e9bf0a2](https://github.com/wseternal/ssetunnel/commit/e9bf0a22b55a57d34237e4b55112433731f1aebb))
* repair shell/desktop reconnection after tab switch ([04ba2dd](https://github.com/wseternal/ssetunnel/commit/04ba2dda67b6749a565bf6ba576fa7d246ba78b1))
* simplify release tasks to single go:release ([1e91b80](https://github.com/wseternal/ssetunnel/commit/1e91b805760251596726d6699bbdf88216da0d9e))

## [1.1.0](https://github.com/wseternal/ssetunnel/compare/v1.0.5...v1.1.0) (2026-08-04)


### Features

* add remote desktop control via robotgo ([#25](https://github.com/wseternal/ssetunnel/issues/25)) ([806d2fc](https://github.com/wseternal/ssetunnel/commit/806d2fcbe8310979339b1674f614af38ed092376))


### Bug Fixes

* switch release builds to native CGo builds ([4394e86](https://github.com/wseternal/ssetunnel/commit/4394e86c926670dddda2a5fe7906c57ffd8ef6d6))

## [1.0.5](https://github.com/wseternal/ssetunnel/compare/v1.0.4...v1.0.5) (2026-08-02)


### Bug Fixes

* **ci:** use shell bash and version.txt for Windows release builds ([2e5b7fd](https://github.com/wseternal/ssetunnel/commit/2e5b7fdd89ee02da1c1cf2736fb338de3385c139))

## [1.0.4](https://github.com/wseternal/ssetunnel/compare/v1.0.3...v1.0.4) (2026-08-02)


### Bug Fixes

* **ci:** align workflows with kimi-code PR [#12](https://github.com/wseternal/ssetunnel/issues/12) fixes ([2d1c650](https://github.com/wseternal/ssetunnel/commit/2d1c650917208dbd0ac246f2ec4ad6093747a1cf))
* cloud shell keyboard input (Delete, Ctrl+A/E/U) and PTY resize ([#23](https://github.com/wseternal/ssetunnel/issues/23)) ([fce5487](https://github.com/wseternal/ssetunnel/commit/fce54873a4aeb9e0c98800ac7f07657c8f4bc893))

## [1.0.3](https://github.com/wseternal/ssetunnel/compare/v1.0.2...v1.0.3) (2026-07-30)


### Bug Fixes

* **ci:** authenticate setup-task to resolve API rate limit ([c52fc69](https://github.com/wseternal/ssetunnel/commit/c52fc69aa12a2054c3633b8b2a1d0f71dd2d162e))

## [1.0.2](https://github.com/wseternal/ssetunnel/compare/v1.0.1...v1.0.2) (2026-07-30)


### Bug Fixes

* use release_pat for release-please ([938ad4e](https://github.com/wseternal/ssetunnel/commit/938ad4ee7e37628c6666b4d082884357f90ea4c2))

## [1.0.1](https://github.com/wseternal/ssetunnel/compare/v1.0.0...v1.0.1) (2026-07-30)


### Bug Fixes

* **console:** register shell connect routes before PathPrefix catch-all ([e2071cf](https://github.com/wseternal/ssetunnel/commit/e2071cfd0578177129cadf7467d18bc6fa631410))

## 1.0.0 (2026-07-30)


### Features

* add --base path prefix and console CSP config ([#4](https://github.com/wseternal/ssetunnel/issues/4)) ([9593d15](https://github.com/wseternal/ssetunnel/commit/9593d1544aa29b07996c5e5b8ed07cad5f45a623))
* add auto-tuning metrics and statistics system ([#15](https://github.com/wseternal/ssetunnel/issues/15)) ([5c432fe](https://github.com/wseternal/ssetunnel/commit/5c432fe7a260ab6927651a1a1ad2d461e2d4c5df))
* add OS service manager for server and agent subcommands ([#11](https://github.com/wseternal/ssetunnel/issues/11)) ([cecd87b](https://github.com/wseternal/ssetunnel/commit/cecd87b5e3c1a0e700798569eb3bed88dac704d3))
* agent routing and dynamic target support ([5de39bf](https://github.com/wseternal/ssetunnel/commit/5de39bf9902e8f078ce89181bd39feb051305328))
* allow non-admin users to view their own sessions and agents ([bc41bbf](https://github.com/wseternal/ssetunnel/commit/bc41bbf18c4ba99ead00f784930e79e4c9e7ea28))
* **auth:** add user-centric authentication (Phases 1-4) ([448a53f](https://github.com/wseternal/ssetunnel/commit/448a53f86aacd70f3429c63c8c1defe81ef3ee8b))
* **auth:** auto-seed admin user on first startup ([19bd1fd](https://github.com/wseternal/ssetunnel/commit/19bd1fda15fdd41eb60df3c8769b59bf53e8c1f9))
* **auth:** implement per-user TOTP with recovery codes ([ba4df1c](https://github.com/wseternal/ssetunnel/commit/ba4df1cb744352753ad9e6abfdfed8d98639e138))
* **auth:** per-user permission flags, remove agent role, fix agent auth ([712ad2a](https://github.com/wseternal/ssetunnel/commit/712ad2ad6a2363c5c6d49f535658b9612deb2f64))
* **build:** embed git short SHA in binary via ldflags ([3f170ae](https://github.com/wseternal/ssetunnel/commit/3f170aed88ced028bf6a21dc5d2a800718cab8d0))
* **cloud-shell:** add browser-based PTY shell via console ([#16](https://github.com/wseternal/ssetunnel/issues/16)) ([41fa5e5](https://github.com/wseternal/ssetunnel/commit/41fa5e5903326b594926e572c118803a3d917db7))
* **console:** add Users tab and username/password login (Phase 2.5) ([ccfa605](https://github.com/wseternal/ssetunnel/commit/ccfa60572224db276eeb612574cb1cb6cb432f40))
* optimize upstream throughput for high-bandwidth workloads ([#10](https://github.com/wseternal/ssetunnel/issues/10)) ([1654866](https://github.com/wseternal/ssetunnel/commit/16548665bde330343f9c7f768225e787559a5aba))
* replace TCP entry listener with HTTP connect endpoints ([#1](https://github.com/wseternal/ssetunnel/issues/1)) ([6556f4e](https://github.com/wseternal/ssetunnel/commit/6556f4ea6881b14631d4eb583cccb5039e73dbdd))
* **server:** PIN redemption flow + per-session yamux ([c7e115a](https://github.com/wseternal/ssetunnel/commit/c7e115a04fb18c5dde4097f5e3e10f393beeea52))
* ssetunnel Cycle 3 ([a7a20bf](https://github.com/wseternal/ssetunnel/commit/a7a20bff920b3d9bcea167124ee81730a2ac19fd))
* transport core for SSE reverse TCP tunnel (cycle 1) ([13a2130](https://github.com/wseternal/ssetunnel/commit/13a2130ef34c3926332f5720f51c3fa16910f9d3))
* **transport:** concurrent POSTs + reorder window + probe (cycle 2) ([0047d64](https://github.com/wseternal/ssetunnel/commit/0047d64499cd338a250efb0ce58fd0e91993d726))
* user level service ([#14](https://github.com/wseternal/ssetunnel/issues/14)) ([77dbcc3](https://github.com/wseternal/ssetunnel/commit/77dbcc35f07b38d0b6a1f333315813500b5fed7f))


### Bug Fixes

* add deprecated aliases for --entry and --server-entry flags ([2cad1ee](https://github.com/wseternal/ssetunnel/commit/2cad1ee65a121341bbe38ac05a3770e74629fb1c))
* add release workflow with native cross-compilation ([#17](https://github.com/wseternal/ssetunnel/issues/17)) ([452aeff](https://github.com/wseternal/ssetunnel/commit/452aeff990835da43033291b6b107d3ab72676d9))
* address pr-review findings for non-admin console view ([ea04ff0](https://github.com/wseternal/ssetunnel/commit/ea04ff09bf3cfbd9aab232171ea756e56c6947b1))
* address review findings from full codebase audit ([e47a8dd](https://github.com/wseternal/ssetunnel/commit/e47a8ddd36cf6bf63a7be9f560395b80242e9482))
* **agent,connect:** use exponential backoff for reconnection retries ([d0d90d6](https://github.com/wseternal/ssetunnel/commit/d0d90d690676a99b12468285b48e83583dd9ade2))
* **agent:** default --server to http://127.0.0.1:8080 ([5e97a11](https://github.com/wseternal/ssetunnel/commit/5e97a1102f6ff90e8deefb4ba53602f879a7fb22))
* **agent:** exit immediately on 401 Unauthorized instead of retrying ([9275554](https://github.com/wseternal/ssetunnel/commit/92755547501fb1b1057e7653dc73326bbd642033))
* **auth,cli:** address second-round review findings ([73213b2](https://github.com/wseternal/ssetunnel/commit/73213b2f9022da3ed182b9a719a89b7d9256985a))
* **auth,consoleapi:** address PR review findings for per-user TOTP ([cb15db0](https://github.com/wseternal/ssetunnel/commit/cb15db0046f399fb0da4b0f53a9fdfa523f0ccac))
* **auth:** Phase 0 security hardening ([72b906a](https://github.com/wseternal/ssetunnel/commit/72b906a42c485048aa1902c6d5a1c87851a58f38))
* **auth:** use native pgx array scanning instead of pq.Array for agent configs ([3b0ae52](https://github.com/wseternal/ssetunnel/commit/3b0ae523ae010d72880c1ff48d49fe0c17e28bff))
* bundle console into single index.html with vite-plugin-singlefile ([#5](https://github.com/wseternal/ssetunnel/issues/5)) ([82a0058](https://github.com/wseternal/ssetunnel/commit/82a00580b4770e1416220aad8df7ded6a88f8d39))
* compute version from version.txt, git tags, or fallback 0.1.0 ([948e3fc](https://github.com/wseternal/ssetunnel/commit/948e3fce21c4e0a53ea9a239b5ab42c1af2c71cf))
* **connect:** prevent ServeRW deadlock when server closes before stdin ([99be399](https://github.com/wseternal/ssetunnel/commit/99be399c7898eaa0e93cc0be4930a849fbd64afd))
* **connect:** validate token at startup and log handshake failures ([17a54f8](https://github.com/wseternal/ssetunnel/commit/17a54f813e200a8ac20bde4ca130b422212fc536))
* **connect:** wait for both copy directions in ServeStdio and add half-close ([10c82f8](https://github.com/wseternal/ssetunnel/commit/10c82f8c113568a6bcd7277597e5610cca58c28f))
* **console:** persist session token to localStorage across page refreshes ([4fd8ee7](https://github.com/wseternal/ssetunnel/commit/4fd8ee7280320e3b8b02d5fe334e7e5811f42d58))
* **console:** use session registry for Shell tab connected agents ([#18](https://github.com/wseternal/ssetunnel/issues/18)) ([6233958](https://github.com/wseternal/ssetunnel/commit/62339583b9e75b7ebe45efe4989373451e240ce7))
* disable CSP header for embedded console frontend ([5c35c97](https://github.com/wseternal/ssetunnel/commit/5c35c9778851cd112061417843ef88db5c07cee1))
* **docs:** correct README quick start, add version cmd, fix Go prerequisite ([4191eb0](https://github.com/wseternal/ssetunnel/commit/4191eb066a0dba9b178cd12cc90b2cbfee10fdc1))
* **frontend:** gate admin APIs behind role check for non-admin users ([aaa12cb](https://github.com/wseternal/ssetunnel/commit/aaa12cbebf9318c18312be4dee3cf44827eac53d))
* **frontend:** replace TOTP banner with Shield icon tooltip indicator ([fa4daa3](https://github.com/wseternal/ssetunnel/commit/fa4daa365e2cdba5503379602f3d990f4761e241))
* harden session lifecycle and agent config guards ([b334520](https://github.com/wseternal/ssetunnel/commit/b33452059c0402045720ef181dc938ced80d945a))
* improve SSH ProxyCommand error messages with friendly output ([9738149](https://github.com/wseternal/ssetunnel/commit/97381491531edd194c50ed95ab916eee2b41c704))
* include /console path in login --console flag default ([5e83543](https://github.com/wseternal/ssetunnel/commit/5e83543d1b6f6b44bde71b062e7d5e1978b0065e))
* **local:** remove debug echo in local.sh ([10e9be3](https://github.com/wseternal/ssetunnel/commit/10e9be3231c47dc9edf1000ba37ff1b0491093e5))
* prefix all console endpoints with /console/ ([#6](https://github.com/wseternal/ssetunnel/issues/6)) ([2de2e82](https://github.com/wseternal/ssetunnel/commit/2de2e8281c8ed88e975af9c0a17f804e79e6abaa))
* prevent embedded postgres from running as root ([#13](https://github.com/wseternal/ssetunnel/issues/13)) ([de12164](https://github.com/wseternal/ssetunnel/commit/de121648cec2328d7fe03971b2d3afe6fa4deab9))
* resolve empty server URL from deprecated flag zero-default overwrite ([#3](https://github.com/wseternal/ssetunnel/issues/3)) ([f157784](https://github.com/wseternal/ssetunnel/commit/f157784a3e89c3b6d45fe993a85635a8182dfbaa))
* **server:** fail eagerly when listen, entry, or console-listen address is already bound ([d1ed2e4](https://github.com/wseternal/ssetunnel/commit/d1ed2e46dbbca1ec16dd6bd83c95f60a24cf661c))
* **server:** set HTTP IdleTimeout to prevent 60s agent disconnections ([e169d49](https://github.com/wseternal/ssetunnel/commit/e169d49d1c4ed1d470da5fe9a3ca16bed5206d60))
* **server:** track bytes_sent/bytes_received in session stats ([dd63f2d](https://github.com/wseternal/ssetunnel/commit/dd63f2d862fadb6294f2eaeb7409c58f50950e80))
* **test:** cancel agent context before server teardown in e2e TestMain ([b35b518](https://github.com/wseternal/ssetunnel/commit/b35b518e0047fd8cc4619def63752a82cd05b21a))
* unify CLI --server flag and multi-session storage ([#12](https://github.com/wseternal/ssetunnel/issues/12)) ([be7e16a](https://github.com/wseternal/ssetunnel/commit/be7e16a323dd85388db6cc1c5a21fa5dfe25f17c))
* update login command and server log for /console/ prefix ([#7](https://github.com/wseternal/ssetunnel/issues/7)) ([61530bc](https://github.com/wseternal/ssetunnel/commit/61530bca3c10a7b3d98dd641f69afbf9fbd74e6c))
* upgrade orcacommon to v0.3.3 for embedded postgres datapath support ([41f3757](https://github.com/wseternal/ssetunnel/commit/41f37575fac71e414711ff1b5f8ff22d27c0d01d))
