using System.Diagnostics;
using System.ServiceProcess;
using System.Text.Json;
using Microsoft.Win32;

namespace BlitQSTray;

/// <summary>Database settings of one BlitQS server.</summary>
public sealed record DatabaseSettings(string Host, int Port, string Database, string User, string Password, bool Ssl, bool SslVerify);

/// <summary>Where a BlitQS server keeps its database settings, how to test them and how to restart it.
/// Installed server: &lt;data&gt;\config\server.env, readable by administrators and the service only, so the
/// window runs elevated. Source folder: ticketing-system\.env, run by the tray itself.</summary>
public sealed class DatabaseTarget
{
    public string EnvPath { get; }
    public string Description { get; }
    private readonly string _node;
    private readonly string _serverDir;
    private readonly Func<Task<string?>> _restart;

    private DatabaseTarget(string envPath, string description, string node, string serverDir, Func<Task<string?>> restart)
    {
        EnvPath = envPath;
        Description = description;
        _node = node;
        _serverDir = serverDir;
        _restart = restart;
    }

    /// <summary>The installed Windows service "BlitQS Server", found through its registration.</summary>
    public static DatabaseTarget? ForWindowsService()
    {
        var name = WindowsServiceControl.BlitQSServer;
        using var key = Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Services\{name}");
        if (key?.GetValue("ImagePath") is not string imagePath) return null;

        var args = SplitCommandLine(Environment.ExpandEnvironmentVariables(imagePath));
        if (args.Count == 0) return null;
        string? Arg(string n)
        {
            var i = args.FindIndex(a => string.Equals(a, n, StringComparison.OrdinalIgnoreCase));
            return i >= 0 && i + 1 < args.Count ? args[i + 1] : null;
        }
        var root = Arg("--root") ?? Path.GetFullPath(Path.Combine(Path.GetDirectoryName(args[0])!, ".."));
        var data = Arg("--data") ?? AppConfig.DataDir;
        return new DatabaseTarget(
            Path.Combine(data, "config", "server.env"),
            "BlitQS Server (Windows service)",
            Path.Combine(root, "node", "node.exe"),
            Path.Combine(root, "server"),
            () => RestartWindowsService(name));
    }

    /// <summary>The server run by the tray from the source folder (ticketing-system).</summary>
    public static DatabaseTarget ForSourceFolder(string root, Func<Task<string?>> restart) => new(
        Path.Combine(root, "ticketing-system", ".env"),
        "BlitQS server (source folder)",
        "node",
        Path.Combine(root, "ticketing-system"),
        restart);

    public DatabaseSettings Load()
    {
        var env = EnvFile.Load(EnvPath);
        return new DatabaseSettings(
            env.Get("DB_HOST") ?? "localhost",
            int.TryParse(env.Get("DB_PORT"), out var port) ? port : 3307,
            env.Get("DB_NAME") ?? "qmsv2",
            env.Get("DB_USER") ?? "root",
            env.Get("DB_PASSWORD") ?? "",
            IsTrue(env.Get("DB_SSL")),
            !IsFalse(env.Get("DB_SSL_VERIFY")));
    }

    /// <summary>Writes the DB_* lines and keeps a copy of the previous file (.bak).</summary>
    public void Save(DatabaseSettings s)
    {
        var env = EnvFile.Load(EnvPath);
        env.Set("DB_HOST", s.Host);
        env.Set("DB_PORT", s.Port.ToString());
        env.Set("DB_NAME", s.Database);
        env.Set("DB_USER", s.User);
        env.Set("DB_PASSWORD", s.Password);
        if (s.Ssl)
        {
            env.Set("DB_SSL", "true");
            if (s.SslVerify) env.Remove("DB_SSL_VERIFY"); else env.Set("DB_SSL_VERIFY", "false");
        }
        else
        {
            env.Remove("DB_SSL");
            env.Remove("DB_SSL_VERIFY");
        }
        File.Copy(EnvPath, EnvPath + ".bak", overwrite: true);
        env.Save();
    }

    public Task<string?> RestartServerAsync() => _restart();

    /// <summary>Runs ticketing-system\helpers\testDatabase.js with the server's own Node.js and mysql2.</summary>
    public async Task<(bool Ok, string Message)> TestAsync(DatabaseSettings s)
    {
        var script = Path.Combine(_serverDir, "helpers", "testDatabase.js");
        if (!File.Exists(script)) return (false, $"Test script not found: {script}");
        var psi = new ProcessStartInfo(_node)
        {
            WorkingDirectory = _serverDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        psi.ArgumentList.Add(script);
        try
        {
            using var p = Process.Start(psi)!;
            var input = JsonSerializer.Serialize(new
            {
                host = s.Host, port = s.Port, database = s.Database, user = s.User, password = s.Password,
                ssl = s.Ssl, sslVerify = s.SslVerify,
            });
            await p.StandardInput.WriteAsync(input);
            p.StandardInput.Close();
            var output = p.StandardOutput.ReadToEndAsync();
            var error = p.StandardError.ReadToEndAsync();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            try
            {
                await p.WaitForExitAsync(timeout.Token);
            }
            catch (OperationCanceledException)
            {
                p.Kill(entireProcessTree: true);
                return (false, "The test did not finish within 30 s.");
            }
            var line = (await output).Split('\n', StringSplitOptions.RemoveEmptyEntries).LastOrDefault();
            if (line == null) return (false, "The test gave no answer. " + (await error).Trim());
            using var doc = JsonDocument.Parse(line);
            return (doc.RootElement.GetProperty("ok").GetBoolean(), doc.RootElement.GetProperty("message").GetString() ?? "");
        }
        catch (Exception ex)
        {
            return (false, $"Could not run the test with {_node}: {ex.Message}");
        }
    }

    private static Task<string?> RestartWindowsService(string name) => Task.Run(() =>
    {
        try
        {
            using var sc = new ServiceController(name);
            if (sc.Status != ServiceControllerStatus.Stopped)
            {
                sc.Stop();
                sc.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(60));
            }
            sc.Start();
            sc.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(60));
            return (string?)null;
        }
        catch (Exception ex)
        {
            return ex.InnerException?.Message ?? ex.Message;
        }
    });

    private static bool IsTrue(string? v) => v != null && (v.Equals("1") || v.Equals("true", StringComparison.OrdinalIgnoreCase) || v.Equals("yes", StringComparison.OrdinalIgnoreCase));
    private static bool IsFalse(string? v) => v != null && (v.Equals("0") || v.Equals("false", StringComparison.OrdinalIgnoreCase) || v.Equals("no", StringComparison.OrdinalIgnoreCase));

    /// <summary>Splits a service command line ("C:\Program Files\...\x.exe" --data D:\x) into arguments.</summary>
    private static List<string> SplitCommandLine(string line)
    {
        var args = new List<string>();
        var current = new System.Text.StringBuilder();
        bool quoted = false, any = false;
        foreach (var c in line)
        {
            if (c == '"') { quoted = !quoted; any = true; }
            else if (char.IsWhiteSpace(c) && !quoted)
            {
                if (any) args.Add(current.ToString());
                current.Clear();
                any = false;
            }
            else { current.Append(c); any = true; }
        }
        if (any) args.Add(current.ToString());
        return args;
    }
}
