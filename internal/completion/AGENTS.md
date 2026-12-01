# Shell Completion

Cobra-style completion engine for the `cli` and `server` binaries. The package depends on no tunnel package. A caller supplies a `Command` tree that mirrors its real command and flag surface.

## Contents

- `completion.go` — the `Command`, `Flag`, and `ArgsFunc` tree types, the `Complete` walk, and the entry point (`Main`) for `__complete`, `__completeNoDesc`, and `completion`.
- `shell.go` — the bash, zsh, and fish scripts. Each script calls `<bin> __completeNoDesc` (fish calls `__complete` for descriptions) and reads the trailing directive line.

## Protocol

The last word of a command line is the fragment under the cursor. The engine prints one candidate per line. A tab starts the description. The final line is `:0` or `:2` (NoFileComp). On `:0` bash and zsh fall back to file names and fish offers nothing; candidates are never merged into that fallback.

## Rules

* Prefix filtering lives in the engine. A shell script never filters.
* `Complete` returns `Default` only for a free-form flag value. Every other position returns `NoFileComp`, so a wrong TAB never lists file names.
* A node with subcommands returns no candidate after an unknown positional word.
* Add a flag or a subcommand to the caller spec, not here. This package holds no ssetunnel vocabulary.
* Bash replaces only the text after the last word-break character (`=`), so a `--flag=value` fragment must be answered with the value alone. The bash script strips the `--flag=` head before `compgen`; keep that branch when editing the script.

## Loading a script

Bash 3.2 on macOS cannot `source <(...)`. Use `eval "$(<bin> completion bash)"`. Zsh needs `compinit` first. Documented in the script header and the README.
