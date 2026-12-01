package completion

import (
	"slices"
	"testing"
)

func testSpec() *Command {
	moduleIDs := func(typed []string, toComplete string) ([]string, Directive) {
		if len(typed) > 0 {
			return nil, NoFileComp
		}
		return Prefix([]string{"mod-a", "mod-b"}, toComplete), NoFileComp
	}
	return &Command{
		Name: "cli",
		Subcommands: []*Command{
			{
				Name:  "agent",
				Flags: []Flag{{Name: "server", TakesValue: true}, {Name: "compress"}},
				Subcommands: []*Command{
					{Name: "start", Flags: []Flag{{Name: "verbose"}}},
					{Name: "reload"},
				},
			},
			{
				Name: "module",
				Subcommands: []*Command{
					{Name: "start", Args: moduleIDs},
					{Name: "install"},
				},
			},
			{
				Name:  "call",
				Flags: []Flag{{Name: "method", TakesValue: true, Values: []string{"GET", "POST"}}},
			},
		},
	}
}

func TestComplete(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		words     []string
		want      []string
		directive Directive
	}{
		{
			name:      "empty line lists root commands",
			words:     []string{""},
			want:      []string{"agent", "module", "call"},
			directive: NoFileComp,
		},
		{
			name:      "prefix filters root commands",
			words:     []string{"ag"},
			want:      []string{"agent"},
			directive: NoFileComp,
		},
		{
			name:      "action words of a command",
			words:     []string{"agent", ""},
			want:      []string{"start", "reload"},
			directive: NoFileComp,
		},
		{
			name:      "flag names",
			words:     []string{"agent", "--"},
			want:      []string{"--server", "--compress", "--help\tprint help for this command"},
			directive: NoFileComp,
		},
		{
			name:      "flag name prefix",
			words:     []string{"agent", "--co"},
			want:      []string{"--compress"},
			directive: NoFileComp,
		},
		{
			name:      "action carries its own flags",
			words:     []string{"agent", "start", "--"},
			want:      []string{"--verbose", "--help\tprint help for this command"},
			directive: NoFileComp,
		},
		{
			name:      "consumed flag value leaves flag position",
			words:     []string{"agent", "--server", "http://x", "--"},
			want:      []string{"--server", "--compress", "--help\tprint help for this command"},
			directive: NoFileComp,
		},
		{
			name:      "free-form flag value falls back to files",
			words:     []string{"agent", "--server", ""},
			want:      nil,
			directive: Default,
		},
		{
			name:      "flag value after equals",
			words:     []string{"call", "--method=PO"},
			want:      []string{"--method=POST"},
			directive: NoFileComp,
		},
		{
			name:      "positional completions",
			words:     []string{"module", "start", ""},
			want:      []string{"mod-a", "mod-b"},
			directive: NoFileComp,
		},
		{
			name:      "positional prefix",
			words:     []string{"module", "start", "mod-b"},
			want:      []string{"mod-b"},
			directive: NoFileComp,
		},
		{
			name:      "filled positional stops",
			words:     []string{"module", "start", "mod-a", ""},
			want:      nil,
			directive: NoFileComp,
		},
		{
			name:      "unknown word offers nothing",
			words:     []string{"bogus", ""},
			want:      nil,
			directive: NoFileComp,
		},
		{
			name:      "double dash ends flag parsing",
			words:     []string{"agent", "--", ""},
			want:      []string{"start", "reload"},
			directive: NoFileComp,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, directive := Complete(testSpec(), tt.words)
			if directive != tt.directive {
				t.Fatalf("directive = %v, want %v", directive, tt.directive)
			}
			if !slices.Equal(got, tt.want) {
				t.Fatalf("candidates = %v, want %v", got, tt.want)
			}
		})
	}
}
