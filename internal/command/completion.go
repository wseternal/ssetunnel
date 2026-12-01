package command

import (
	"slices"

	"github.com/wseternal/ssetunnel/internal/completion"
)

// serviceVerbs lists the OS service verbs in help order. A binary passes a
// skip list for verbs it does not support.
var serviceVerbs = []struct{ name, help string }{
	{"run", "run in the foreground"},
	{"start", "install and start the OS service"},
	{"stop", "stop the OS service"},
	{"restart", "restart the OS service"},
	{"status", "print the OS service status"},
	{"reload", "send SIGHUP to the running service"},
	{"uninstall", "stop and uninstall the OS service"},
}

// ActionNodes returns one completion node per OS service verb. Each node
// carries the runtime flags plus the installer flags, because an action
// accepts the same flags as a bare run. skip names the verbs to leave out.
func ActionNodes(flags, extra []completion.Flag, skip ...string) []*completion.Command {
	shared := make([]completion.Flag, 0, len(flags)+len(extra)+1)
	shared = append(shared, flags...)
	shared = append(shared, completion.Flag{
		Name:       "service-user",
		Help:       "OS user that runs the service (start, run)",
		TakesValue: true,
	})
	shared = append(shared, extra...)

	out := make([]*completion.Command, 0, len(serviceVerbs))
	for _, verb := range serviceVerbs {
		if slices.Contains(skip, verb.name) {
			continue
		}
		out = append(out, &completion.Command{Name: verb.name, Help: verb.help, Flags: shared})
	}
	return out
}

// ServerCompletionSpec returns the shell completion tree for the server
// binary. Keep serverFlags in sync with the flag definitions in RunServer.
// Deprecated flags such as --base and --totp-secret are left out on purpose.
func ServerCompletionSpec() *completion.Command {
	flags := serverFlags()
	root := &completion.Command{
		Name:        "server",
		Help:        "run the public tunnel server",
		Flags:       flags,
		Subcommands: ActionNodes(flags, nil),
	}
	root.Subcommands = append(root.Subcommands, &completion.Command{
		Name: "version",
		Help: "print the build version and git revision",
	})
	return root
}

// serverFlags lists the runtime flags of RunServer.
func serverFlags() []completion.Flag {
	return []completion.Flag{
		{Name: "listen", Help: "HTTP listen address for tunnel endpoints", TakesValue: true},
		{Name: "console-listen", Help: "HTTP listen address for the admin console SPA", TakesValue: true},
		{Name: "heartbeat", Help: "SSE heartbeat interval", TakesValue: true},
		{Name: "db-url", Help: "PostgreSQL DB connection URL (empty uses a testcontainer)", TakesValue: true},
		{Name: "disable-auth", Help: "disable authentication enforcement"},
		{Name: "console-prefix", Help: "URL prefix to strip on the console port", TakesValue: true},
		{Name: "metrics-dir", Help: "BadgerDB metrics directory (empty disables metrics)", TakesValue: true},
		{Name: "metrics-retention", Help: "how long to retain metrics data", TakesValue: true},
		{Name: "metrics-flush", Help: "metrics flush interval", TakesValue: true},
		{Name: "tuner-interval", Help: "auto-tuner evaluation interval", TakesValue: true},
		{Name: "object-store-dir", Help: "server-local module object storage root (empty disables it)", TakesValue: true},
	}
}
