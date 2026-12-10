package clicommand

import (
	"github.com/wseternal/ssetunnel/internal/agentmod"
	"github.com/wseternal/ssetunnel/internal/command"
	"github.com/wseternal/ssetunnel/internal/completion"
)

// CompletionSpec returns the shell completion tree for the client binary.
// Keep the flags in this file in sync with the flag definitions in RunLogin,
// RunAgent, RunConnect, RunProbe, RunModule, RunConsole, and RunUI.
// Deprecated flags such as --base are left out on purpose.
func CompletionSpec() *completion.Command {
	return &completion.Command{
		Name: BinaryName,
		Subcommands: []*completion.Command{
			loginCompletion(),
			agentCompletion(),
			connectCompletion(),
			probeCompletion(),
			moduleCompletion(),
			consoleCompletion(),
			uiCompletion(),
			completionCommand(),
			{Name: "version", Help: "print the build version and git revision"},
		},
	}
}

func loginCompletion() *completion.Command {
	return &completion.Command{
		Name: "login",
		Help: "authenticate and store a session for agent and connect",
		Flags: []completion.Flag{
			{Name: "server", Help: "tunnel server URL (console port)", TakesValue: true},
			{Name: "tunnel-server", Help: "tunnel server URL to save in the session", TakesValue: true},
		},
	}
}

func agentCompletion() *completion.Command {
	flags := []completion.Flag{
		{Name: "server", Help: "tunnel server URL (default: from the saved session)", TakesValue: true},
		{Name: "target", Help: "TCP address to forward streams to (empty = dynamic target mode)", TakesValue: true},
		{Name: "id", Help: "agent identifier for routing", TakesValue: true},
		{Name: "batch-size", Help: "upstream batch ceiling in bytes", TakesValue: true},
		{Name: "concurrency", Help: "upstream POST sender depth", TakesValue: true},
		{Name: "compress", Help: "negotiate gzip-per-batch upstream encoding"},
		{Name: "no-auto-tune", Help: "disable server auto-tuning"},
		{Name: "verbose", Help: "enable detailed shell and control tracing logs"},
		{Name: "module-probe-timeout", Help: "budget for one module manifest probe", TakesValue: true},
	}
	return &completion.Command{
		Name:        "agent",
		Help:        "run the agent inside the restricted network",
		Flags:       flags,
		Subcommands: command.ActionNodes(flags, nil),
	}
}

func connectCompletion() *completion.Command {
	flags := []completion.Flag{
		{Name: "server", Help: "tunnel server URL (default: from the saved session)", TakesValue: true},
		{Name: "agent", Help: "agent identifier to connect to", TakesValue: true},
		{Name: "target", Help: "target address on the agent machine", TakesValue: true},
		{Name: "local", Help: "local listen address, or - for stdio mode", TakesValue: true},
		{Name: "batch-size", Help: "upstream batch ceiling in bytes", TakesValue: true},
	}
	nameFlag := completion.Flag{
		Name:       "name",
		Help:       "named connect service instance (required for service actions)",
		TakesValue: true,
	}
	return &completion.Command{
		Name:        "connect",
		Help:        "run the user connect client wrapper",
		Flags:       flags,
		Subcommands: command.ActionNodes(flags, []completion.Flag{nameFlag}, "reload"),
	}
}

func probeCompletion() *completion.Command {
	return &completion.Command{
		Name: "probe",
		Help: "measure a server POST path (body cap, throttling)",
		Flags: []completion.Flag{
			{Name: "server", Help: "tunnel server URL", TakesValue: true},
		},
	}
}

func moduleCompletion() *completion.Command {
	return &completion.Command{
		Name: "module",
		Help: "manage agent modules",
		Subcommands: []*completion.Command{
			{
				Name: "install",
				Help: "install a module package",
				Flags: []completion.Flag{
					{Name: "executable", Help: "path to the module executable", TakesValue: true},
					{Name: "openapi", Help: "path to the OpenAPI YAML file", TakesValue: true},
					{Name: "revision", Help: "module revision string", TakesValue: true},
				},
			},
			{Name: "start", Help: "enable a module", Args: moduleIDArgument},
			{Name: "stop", Help: "disable a module", Args: moduleIDArgument},
			{Name: "restart", Help: "restart a module", Args: moduleIDArgument},
			{Name: "status", Help: "show module status", Args: moduleIDArgument},
			{Name: "remove", Help: "remove an installed module", Args: moduleIDArgument},
			{Name: "list", Help: "list all installed modules"},
		},
	}
}

// moduleIDArgument completes the module ID that the module lifecycle
// commands accept as their only positional argument.
func moduleIDArgument(typed []string, toComplete string) ([]string, completion.Directive) {
	if len(typed) > 0 {
		return nil, completion.NoFileComp
	}
	dataDir, err := AgentDataDir()
	if err != nil {
		return nil, completion.NoFileComp
	}
	return completion.Prefix(agentmod.InstalledModuleIDs(dataDir), toComplete), completion.NoFileComp
}

func consoleCompletion() *completion.Command {
	server := completion.Flag{Name: "server", Help: "console base URL (default: saved login session)", TakesValue: true}
	jsonOut := completion.Flag{Name: "json", Help: "print JSON instead of a table"}
	return &completion.Command{
		Name: "console",
		Help: "inspect and call live console modules",
		Subcommands: []*completion.Command{
			{Name: "list-agents", Help: "list agents connected to the console", Flags: []completion.Flag{server, jsonOut}},
			{Name: "list-modules", Help: "list modules exposed by an agent", Flags: []completion.Flag{server, jsonOut}},
			{Name: "schema", Help: "print operation schemas for a module", Flags: []completion.Flag{server}},
			{Name: "openapi", Help: "print the module OpenAPI document", Flags: []completion.Flag{server}},
			{
				Name: "call",
				Help: "invoke a module operation",
				Flags: []completion.Flag{
					server,
					{Name: "method", Help: "operation method", TakesValue: true,
						Values: []string{"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}},
					{Name: "path", Help: "operation path, query included", TakesValue: true},
					{Name: "operation", Help: "operation ID from the schema view", TakesValue: true},
					{Name: "d", Help: "JSON body, @file, or @- for stdin", TakesValue: true},
					{Name: "data", Help: "JSON body, @file, or @- for stdin", TakesValue: true},
					{Name: "i", Help: "print the status line and response headers"},
					{Name: "include", Help: "print the status line and response headers"},
					{Name: "H", Help: "request header in \"Name: value\" form (repeatable)", TakesValue: true},
					{Name: "header", Help: "request header in \"Name: value\" form (repeatable)", TakesValue: true},
				},
			},
			{Name: "help", Help: "print console usage"},
			{
				Name: "default-agent",
				Help: "show or set the default agent",
				Flags: []completion.Flag{
					server,
					{Name: "unset", Help: "clear the default agent"},
				},
			},
		},
	}
}

func uiCompletion() *completion.Command {
	return &completion.Command{
		Name: "ui",
		Help: "serve the client UI on a secured loopback URL",
		Flags: []completion.Flag{
			{Name: "listen", Help: "loopback listen address (default: random port)", TakesValue: true},
			{Name: "no-open", Help: "do not open the browser automatically"},
		},
	}
}

func completionCommand() *completion.Command {
	return &completion.Command{
		Name: "completion",
		Help: "print a shell completion script",
		Subcommands: []*completion.Command{
			{Name: "bash", Help: "print the bash completion script"},
			{Name: "zsh", Help: "print the zsh completion script"},
			{Name: "fish", Help: "print the fish completion script"},
		},
	}
}
