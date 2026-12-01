// Package completion implements shell completion for the ssetunnel command
// binaries. The engine follows the Cobra completion protocol: the hidden
// __complete command prints one candidate per line and ends with a directive
// line ":N". The bash, zsh, and fish scripts printed by the completion command
// call that hidden command from each shell's native completion hook.
//
// The package has no dependencies on the tunnel packages. A caller supplies a
// Command tree that mirrors its real command and flag surface.
package completion

import (
	"fmt"
	"io"
	"os"
	"strings"
)

// Directive tells the shell how to treat the candidate list.
type Directive int

const (
	// Default hands the position back to the shell. The wrappers never merge
	// candidates into that fallback, so a Default result carries none.
	Default Directive = 0
	// NoFileComp completes only the returned candidates.
	NoFileComp Directive = 2
)

// String returns the directive name. The completion entry point prints it to
// stderr for debugging.
func (d Directive) String() string {
	if d&NoFileComp != 0 {
		return "ShellCompDirectiveNoFileComp"
	}
	return "ShellCompDirectiveDefault"
}

// Flag describes one command flag.
type Flag struct {
	// Name is the flag name without the leading dashes.
	Name string
	// Help is a one-line description. Empty means no description.
	Help string
	// TakesValue is true when the flag consumes the next word.
	TakesValue bool
	// Values lists the accepted values. Empty means a free-form value.
	Values []string
}

// ArgsFunc returns candidates for a positional argument.
// typed holds the positional arguments already entered for the command.
// toComplete holds the fragment that the user typed for this argument.
type ArgsFunc func(typed []string, toComplete string) ([]string, Directive)

// Command is one node in the completion tree.
type Command struct {
	// Name is the command or subcommand word.
	Name string
	// Help is a one-line description. Empty means no description.
	Help string
	// Flags lists the flags of this command. A command with service actions
	// keeps the runtime flags on each action node.
	Flags []Flag
	// Subcommands lists the child commands.
	Subcommands []*Command
	// Args completes positional arguments. Nil means the command accepts no
	// completable positional argument.
	Args ArgsFunc
}

// Complete returns the candidates for a partial command line. The last word
// is the fragment under the cursor. An empty word list completes the root.
func Complete(root *Command, words []string) ([]string, Directive) {
	if len(words) == 0 {
		words = []string{""}
	}
	frag := words[len(words)-1]

	node := root
	var positional []string
	var valueFlag *Flag
	flagsDone := false

	for i := 0; i < len(words)-1; i++ {
		word := words[i]
		valueFlag = nil

		if !flagsDone && word == "--" {
			flagsDone = true
			continue
		}
		if !flagsDone && strings.HasPrefix(word, "-") && word != "-" {
			name, _, hasValue := parseFlagWord(word)
			if flag, ok := findFlag(node.Flags, name); ok && flag.TakesValue && !hasValue {
				if i+1 < len(words)-1 {
					i++ // consume the flag value
				} else {
					valueFlag = &flag
				}
			}
			continue
		}
		if sub := findCommand(node, word); sub != nil && len(positional) == 0 {
			node = sub
			continue
		}
		positional = append(positional, word)
	}

	// The fragment completes a flag value.
	if valueFlag != nil {
		if len(valueFlag.Values) == 0 {
			return nil, Default
		}
		return Prefix(valueFlag.Values, frag), NoFileComp
	}

	// The fragment starts a flag name or a flag value after "=".
	if strings.HasPrefix(frag, "-") {
		if name, value, hasValue := parseFlagWord(frag); hasValue {
			flag, ok := findFlag(node.Flags, name)
			if !ok || len(flag.Values) == 0 {
				return nil, NoFileComp
			}
			head := frag[:len(frag)-len(value)]
			out := make([]string, 0, len(flag.Values))
			for _, candidate := range Prefix(flag.Values, value) {
				out = append(out, head+candidate)
			}
			return out, NoFileComp
		}
		return flagCandidates(node.Flags, frag), NoFileComp
	}

	if len(node.Subcommands) > 0 {
		if len(positional) > 0 {
			// The typed word is not a subcommand. Do not offer subcommands
			// again after an unknown word.
			return nil, NoFileComp
		}
		out := make([]string, 0, len(node.Subcommands))
		for _, sub := range node.Subcommands {
			if strings.HasPrefix(sub.Name, frag) {
				out = append(out, describe(sub.Name, sub.Help))
			}
		}
		return out, NoFileComp
	}
	if node.Args != nil {
		return node.Args(positional, frag)
	}
	return nil, NoFileComp
}

// Prefix returns the values that start with the given prefix.
func Prefix(values []string, prefix string) []string {
	out := make([]string, 0, len(values))
	for _, value := range values {
		if strings.HasPrefix(value, prefix) {
			out = append(out, value)
		}
	}
	return out
}

// parseFlagWord splits a flag word into its name and its inline value.
// "--listen" gives "listen". "--method=GET" gives "method", "GET", true.
func parseFlagWord(word string) (name, value string, hasValue bool) {
	trimmed := strings.TrimLeft(word, "-")
	if before, after, ok := strings.Cut(trimmed, "="); ok {
		return before, after, true
	}
	return trimmed, "", false
}

// findFlag returns the flag with the given name.
func findFlag(flags []Flag, name string) (Flag, bool) {
	for _, candidate := range flags {
		if candidate.Name == name {
			return candidate, true
		}
	}
	return Flag{}, false
}

// findCommand returns the subcommand with the given word.
func findCommand(node *Command, word string) *Command {
	for _, sub := range node.Subcommands {
		if sub.Name == word {
			return sub
		}
	}
	return nil
}

// flagCandidates returns flag names that match the fragment. The help flag is
// always offered because every command accepts it.
func flagCandidates(flags []Flag, frag string) []string {
	all := make([]Flag, 0, len(flags)+1)
	all = append(all, flags...)
	all = append(all, Flag{Name: "help", Help: "print help for this command"})

	out := make([]string, 0, len(all))
	for _, flag := range all {
		name := "--" + flag.Name
		if strings.HasPrefix(name, frag) {
			out = append(out, describe(name, flag.Help))
		}
	}
	return out
}

// describe adds the description to a candidate in the "value\thelp" form.
func describe(value, help string) string {
	if help == "" {
		return value
	}
	return value + "\t" + help
}

// Main runs one completion entry point. It reports handled=false when name is
// not a completion command so the caller can continue its own dispatch. Both
// callers invoke it before flag parsing.
func Main(spec *Command, name string, args []string) (code int, handled bool) {
	switch name {
	case "__complete":
		return writeCandidates(os.Stdout, spec, args, true), true
	case "__completeNoDesc":
		return writeCandidates(os.Stdout, spec, args, false), true
	case "completion":
		return writeScript(os.Stdout, spec, args), true
	}
	return 0, false
}

// writeCandidates prints one candidate per line and ends with the directive
// line. The directive line always starts with a colon.
func writeCandidates(w io.Writer, spec *Command, words []string, withDesc bool) int {
	candidates, directive := Complete(spec, words)
	for _, candidate := range candidates {
		if !withDesc {
			candidate = strings.SplitN(candidate, "\t", 2)[0]
		}
		fmt.Fprintln(w, candidate)
	}
	fmt.Fprintf(w, ":%d\n", int(directive))
	fmt.Fprintf(os.Stderr, "Completion ended with directive: %s\n", directive)
	return 0
}

// writeScript prints the completion script for one shell.
func writeScript(w io.Writer, spec *Command, args []string) int {
	if len(args) == 0 {
		fmt.Fprintf(os.Stderr, "usage: %s completion <bash|zsh|fish>\n", spec.Name)
		return 2
	}
	script, err := Script(spec.Name, args[0])
	if err != nil {
		fmt.Fprintf(os.Stderr, "%s completion: %v\n", spec.Name, err)
		return 1
	}
	fmt.Fprint(w, script)
	return 0
}
