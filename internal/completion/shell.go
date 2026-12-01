package completion

import (
	"fmt"
	"strings"
)

// Script returns the completion script for one shell. The script calls
// "<bin> __completeNoDesc" and falls back to file names on a Default directive.
func Script(bin, shell string) (string, error) {
	switch shell {
	case "bash":
		return bashScript(bin), nil
	case "zsh":
		return zshScript(bin), nil
	case "fish":
		return fishScript(bin), nil
	}
	return "", fmt.Errorf("unsupported shell %q (use bash, zsh, or fish)", shell)
}

// funcName turns a binary name into a shell function name.
func funcName(bin string) string {
	return strings.NewReplacer("-", "_", ".", "_", "/", "_").Replace(bin)
}

func bashScript(bin string) string {
	fn := "_" + funcName(bin) + "_completion"
	return fmt.Sprintf(`# bash completion for %[1]s.
# Load it for the current shell:     eval "$(%[1]s completion bash)"
# Or install it from a file:         %[1]s completion bash > ~/.%[1]s.bash
%[2]s() {
    local -a words=("${COMP_WORDS[@]:1:COMP_CWORD}")
    local -a candidates=()
    local line out directive=0
    if (( COMP_CWORD >= ${#COMP_WORDS[@]} )); then
        words+=("")
    fi
    out=$(%[1]s __completeNoDesc "${words[@]}" 2>/dev/null)
    while IFS= read -r line; do
        if [[ $line == :* ]]; then
            directive=${line#:}
        elif [[ -n $line ]]; then
            candidates+=("$line")
        fi
    done <<< "$out"
    local cur=${COMP_WORDS[COMP_CWORD]:-}
    # Bash replaces only the text after the last word-break character, so a
    # fragment of the form --flag=value is answered with the value alone.
    local value=$cur head=
    if [[ $cur == *=* ]]; then
        head=${cur%%%%=*}=
        value=${cur#*=}
    fi
    if (( directive & 2 )); then
        if [[ -z $head ]]; then
            COMPREPLY=($(compgen -W "${candidates[*]}" -- "$cur"))
            return 0
        fi
        local -a values=()
        local candidate
        for candidate in "${candidates[@]}"; do
            values+=("${candidate#"$head"}")
        done
        COMPREPLY=($(compgen -W "${values[*]}" -- "$value"))
        return 0
    fi
    COMPREPLY=($(compgen -f -- "$value"))
    compopt -o filenames 2>/dev/null
}
complete -F %[2]s %[1]s
`, bin, fn)
}

func zshScript(bin string) string {
	fn := "_" + funcName(bin) + "_completion"
	return fmt.Sprintf(`#compdef %[1]s
# zsh completion for %[1]s.
# Load it for the current shell (compinit must already run):
#   source <(%[1]s completion zsh)
# Or install it as an autoloaded function:
#   %[1]s completion zsh > "${fpath[1]}/_%[1]s"
%[2]s() {
    local -a args candidates response
    local i entry directive=0
    for (( i = 2; i <= CURRENT; i++ )); do
        args+=("${words[i]}")
    done
    response=("${(@f)$(%[1]s __completeNoDesc "${args[@]}" 2>/dev/null)}")
    for entry in "${response[@]}"; do
        if [[ $entry == :* ]]; then
            directive=${entry#:}
        elif [[ -n $entry ]]; then
            candidates+=("$entry")
        fi
    done
    if (( directive & 2 )); then
        (( ${#candidates} )) && compadd -a candidates
        return
    fi
    _files
}
compdef %[2]s %[1]s
`, bin, fn)
}

func fishScript(bin string) string {
	fn := "__" + funcName(bin) + "_perform_completion"
	return fmt.Sprintf(`# fish completion for %[1]s.
# Load it for the current shell:
#   %[1]s completion fish | source
# Or install it:
#   %[1]s completion fish > ~/.config/fish/completions/%[1]s.fish
function %[2]s
    set -l tokens (commandline -opc)
    set -l words $tokens[2..-1]
    set -l out (%[1]s __complete $words (commandline -ct) 2>/dev/null)
    for line in $out
        if test -n "$line"; and not string match -q ':*' -- $line
            printf '%%s\n' $line
        end
    end
end
complete -c %[1]s -f -a "(%[2]s)"
`, bin, fn)
}
