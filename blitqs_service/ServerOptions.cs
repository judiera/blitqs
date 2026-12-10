namespace BlitQSService;

/// <summary>Where the program and the site data are. Install layout:
/// <code>
/// &lt;root&gt;\node\node.exe, &lt;root&gt;\server\blitqs2_server.js, &lt;root&gt;\apps\{admin,kiosk,screen}, &lt;root&gt;\service\BlitQSService.exe
/// &lt;data&gt;\config\server.env, &lt;data&gt;\logs, &lt;data&gt;\media, &lt;data&gt;\gallery, &lt;data&gt;\branding
/// </code></summary>
public sealed record ServerOptions(string Root, string DataDir)
{
    public const string ServiceName = "BlitQSServer";

    public static string DefaultDataDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "BlitQS");

    public string NodeExe => Path.Combine(Root, "node", "node.exe");
    public string ServerDir => Path.Combine(Root, "server");
    public string ServerScript => Path.Combine(ServerDir, "blitqs2_server.js");
    public string AppsDir => Path.Combine(Root, "apps");
    public string LogDir => Path.Combine(DataDir, "logs");

    /// <summary>--root defaults to the folder above service\, --data to %ProgramData%\BlitQS.</summary>
    public static ServerOptions FromArgs(string[] args)
    {
        string? Arg(string name)
        {
            var i = Array.FindIndex(args, a => string.Equals(a, name, StringComparison.OrdinalIgnoreCase));
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        var root = Arg("--root") ?? Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, ".."));
        var data = Arg("--data") ?? DefaultDataDir;
        return new ServerOptions(Path.GetFullPath(root), Path.GetFullPath(data));
    }

    /// <summary>Missing pieces of the install, as readable messages.</summary>
    public IEnumerable<string> Problems()
    {
        if (!File.Exists(NodeExe)) yield return $"node.exe not found: {NodeExe}";
        if (!File.Exists(ServerScript)) yield return $"Server not found: {ServerScript}";
        if (!Directory.Exists(AppsDir)) yield return $"Apps folder not found: {AppsDir}";
        var env = Path.Combine(DataDir, "config", "server.env");
        if (!File.Exists(env)) yield return $"Configuration not found: {env}";
    }
}
