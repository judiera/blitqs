using System.Text.Json;
using System.Text.Json.Serialization;

namespace BlitQSTray;

/// <summary>One supervised BlitQS component.</summary>
public sealed class ServiceDefinition
{
    public string Key { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>Folder relative to the BlitQS root.</summary>
    public string Dir { get; set; } = "";
    /// <summary>Command run through cmd.exe in that folder, e.g. "npm start".</summary>
    public string Command { get; set; } = "";
    public int Port { get; set; }
    public string? OpenUrl { get; set; }
    public bool AutoStart { get; set; } = true;
    public bool AutoRestart { get; set; } = true;
    /// <summary>How long the port may stay closed after launch before the service counts as not responding.</summary>
    public int StartupTimeoutSeconds { get; set; } = 120;
    public Dictionary<string, string> Env { get; set; } = new();
    /// <summary>Set when this is a Windows service (e.g. BlitQSServer): the tray starts and stops the service
    /// instead of running Command, and shows its log file.</summary>
    public string? WindowsService { get; set; }
    /// <summary>Log file name prefix (&lt;prefix&gt;_yyyy-MM-dd.log); defaults to Key.</summary>
    public string? LogName { get; set; }
}

/// <summary>Settings stored in %LOCALAPPDATA%\BlitQSTray\blitqs-tray.json.</summary>
public sealed class AppConfig
{
    /// <summary>QMS_V2 folder. When empty it is detected by walking up from the exe folder.</summary>
    public string? RootDir { get; set; }
    /// <summary>"development" (one dev server per app) or "production" (one server process serving the built apps).</summary>
    public string Mode { get; set; } = Development;
    public bool StartAllOnLaunch { get; set; } = true;

    public const string Development = "development";
    public const string Production = "production";
    public bool IsProduction => Mode == Production;
    public bool Notifications { get; set; } = true;
    public List<ServiceDefinition> Services { get; set; } = new();

    public static string ConfigDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BlitQSTray");

    /// <summary>The installed copy (tray\ next to server\ and node\) keeps its own settings, so it never
    /// mixes its service list with a copy run from the source folder.</summary>
    public static string ConfigPath => Path.Combine(ConfigDir,
        IsPackage(Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, ".."))) ? "blitqs-tray-installed.json" : "blitqs-tray.json");

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static AppConfig LoadOrCreate()
    {
        MigrateOldSettings();
        if (File.Exists(ConfigPath))
        {
            var loaded = JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(ConfigPath), JsonOptions);
            if (loaded is { Services.Count: > 0 }) return loaded;
        }

        // New install: production when the apps are already built, else development
        var config = new AppConfig();
        var root = config.ResolveRoot();
        config.Mode = root != null && (IsPackage(root) || HasBuilds(root)) ? Production : Development;
        config.Services = DefaultServices(config.Mode, root ?? "");
        config.Save();
        return config;
    }

    /// <summary>Settings saved before the rename to BlitQS (%LOCALAPPDATA%\QmsTray\qms-tray*.json) are copied
    /// once, with the old Windows service name replaced.</summary>
    private static void MigrateOldSettings()
    {
        if (File.Exists(ConfigPath)) return;
        var oldDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "QmsTray");
        var old = Path.Combine(oldDir, Path.GetFileName(ConfigPath).Replace("blitqs-tray", "qms-tray"));
        if (!File.Exists(old)) return;
        try
        {
            Directory.CreateDirectory(ConfigDir);
            File.WriteAllText(ConfigPath, File.ReadAllText(old).Replace("\"QMSServer\"", "\"BlitQSServer\""));
        }
        catch
        {
            // Not fatal: default settings are created instead.
        }
    }

    /// <summary>Fits the service list to this machine: an installed copy always uses its own services, and in
    /// production the server is the Windows service "BlitQS Server" when it is installed. Returns true if changed.</summary>
    public bool Reconcile(string root)
    {
        if (IsPackage(root))
        {
            var wanted = PackageServices(root);
            if (Mode == Production && Same(Services, wanted)) return false;
            Mode = Production;
            Services = wanted;
            return true;
        }

        if (Mode != Production) return false;
        var backend = Services.FindIndex(s => s.Key == "backend");
        var installed = WindowsServiceControl.IsInstalled(WindowsServiceControl.BlitQSServer);
        if (backend < 0 || installed == !string.IsNullOrEmpty(Services[backend].WindowsService)) return false;
        Services[backend] = installed ? ServerAsWindowsService() : RepoServer();
        return true;
    }

    private static bool Same(List<ServiceDefinition> a, List<ServiceDefinition> b) =>
        JsonSerializer.Serialize(a, JsonOptions) == JsonSerializer.Serialize(b, JsonOptions);

    /// <summary>Installed copy: node\node.exe and server\ next to the tray's folder.</summary>
    public static bool IsPackage(string root) =>
        File.Exists(Path.Combine(root, "server", "blitqs2_server.js")) &&
        File.Exists(Path.Combine(root, "node", "node.exe"));

    /// <summary>Site data of an installed copy (configuration, uploads, logs).</summary>
    public static string DataDir =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "BlitQS");

    /// <summary>Installed copy: %ProgramData%\BlitQS\logs (shared with the service). Source folder: &lt;root&gt;\logs.</summary>
    public static string LogDir(string root) =>
        IsPackage(root) ? Path.Combine(DataDir, "logs") : Path.Combine(root, "logs");

    /// <summary>Built apps that the backend serves in production mode, relative to the BlitQS root.</summary>
    public static readonly string[] BuildIndexFiles =
    {
        Path.Combine("admin-interface", "build", "index.html"),
        Path.Combine("blitqs_touchscreen", "build", "index.html"),
        Path.Combine("blitqs_screen_v2", "dist", "index.html"),
    };

    public static List<string> MissingBuilds(string root) =>
        BuildIndexFiles.Where(f => !File.Exists(Path.Combine(root, f))).ToList();

    public static bool HasBuilds(string root) => MissingBuilds(root).Count == 0;

    public void Save()
    {
        Directory.CreateDirectory(ConfigDir);
        File.WriteAllText(ConfigPath, JsonSerializer.Serialize(this, JsonOptions));
    }

    /// <summary>Returns the BlitQS root folder (the one containing ticketing-system), or null if not found.</summary>
    public string? ResolveRoot()
    {
        if (!string.IsNullOrWhiteSpace(RootDir))
            return IsBlitQSRoot(RootDir) ? Path.GetFullPath(RootDir) : null;

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            if (IsBlitQSRoot(dir.FullName)) return dir.FullName;
            dir = dir.Parent;
        }
        return null;
    }

    private static bool IsBlitQSRoot(string path) =>
        IsPackage(path) ||
        (Directory.Exists(Path.Combine(path, "ticketing-system")) && Directory.Exists(Path.Combine(path, "admin-interface")));

    public static List<ServiceDefinition> DefaultServices(string mode, string root) =>
        IsPackage(root) ? PackageServices(root) : mode == Production ? ProductionServices() : DevelopmentServices();

    /// <summary>One Node process serves the API (3000) and the built admin, kiosk and screen apps (3001, 3003, 3004).</summary>
    private static List<ServiceDefinition> ProductionServices() => new()
    {
        WindowsServiceControl.IsInstalled(WindowsServiceControl.BlitQSServer) ? ServerAsWindowsService() : RepoServer(),
        PrintService(),
    };

    private static ServiceDefinition RepoServer() => new()
    {
        Key = "backend", Name = "BlitQS server (API + apps)", Dir = "ticketing-system", Command = "node blitqs2_server.js",
        Port = 3000, OpenUrl = "http://localhost:3001", StartupTimeoutSeconds = 60,
        Env = { ["SERVE_APPS"] = "1" },
    };

    /// <summary>The server runs as the Windows service installed by tools\install-service.ps1.</summary>
    private static ServiceDefinition ServerAsWindowsService() => new()
    {
        Key = "backend", Name = "BlitQS server (Windows service)", Dir = "", Command = "",
        Port = 3000, OpenUrl = "http://localhost:3001", StartupTimeoutSeconds = 90, AutoRestart = false,
        WindowsService = WindowsServiceControl.BlitQSServer, LogName = "server",
    };

    /// <summary>Installed copy: the server is always the Windows service "BlitQS Server". The tray can't run it
    /// itself: its configuration is readable by administrators and the service only.</summary>
    private static List<ServiceDefinition> PackageServices(string root) => new()
    {
        ServerAsWindowsService(),
        new ServiceDefinition
        {
            Key = "print", Name = "Print service", Dir = "print",
            Command = $"\"{Path.Combine(root, "print", "TicketPrinterService.exe")}\"",
            Port = 3101, OpenUrl = "http://localhost:3101/health", StartupTimeoutSeconds = 60,
        },
    };

    private static ServiceDefinition PrintService() => new()
    {
        Key = "print", Name = "Print service", Dir = "ticket_printer_service", Command = "dotnet run",
        Port = 3101, OpenUrl = "http://localhost:3101/health", StartupTimeoutSeconds = 180,
    };

    private static List<ServiceDefinition> DevelopmentServices() => new()
    {
        new ServiceDefinition
        {
            Key = "backend", Name = "Backend API", Dir = "ticketing-system", Command = "npm start",
            Port = 3000, OpenUrl = "http://localhost:3000/display/health", StartupTimeoutSeconds = 60,
        },
        new ServiceDefinition
        {
            Key = "admin", Name = "Admin interface", Dir = "admin-interface", Command = "npm start",
            Port = 3001, OpenUrl = "http://localhost:3001", Env = { ["BROWSER"] = "none" },
        },
        new ServiceDefinition
        {
            Key = "touchscreen", Name = "Kiosk (touchscreen)", Dir = "blitqs_touchscreen", Command = "npm start",
            Port = 3003, OpenUrl = "http://localhost:3003", Env = { ["BROWSER"] = "none" },
        },
        new ServiceDefinition
        {
            Key = "screen", Name = "Display screen", Dir = "blitqs_screen_v2", Command = "npm start",
            Port = 3004, OpenUrl = "http://localhost:3004",
        },
        PrintService(),
        new ServiceDefinition
        {
            Key = "voice", Name = "Voice service", Dir = "voice-service", Command = "npm start",
            Port = 3100, OpenUrl = "http://localhost:3100/health", Env = { ["TTS_ENGINE"] = "sapi" },
        },
    };
}
