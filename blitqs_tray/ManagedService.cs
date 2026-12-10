using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;

namespace BlitQSTray;

public enum ServiceState
{
    Stopped,
    Starting,
    Running,
    /// <summary>Port is open but the process was not started by BlitQS Tray.</summary>
    External,
    /// <summary>Our process is alive but its port stays closed.</summary>
    NotResponding,
    Crashed,
    Stopping,
}

/// <summary>
/// One supervised service. All public members and events are used on the UI thread;
/// process callbacks are marshalled through the UI SynchronizationContext.
/// </summary>
public sealed class ManagedService : IDisposable
{
    private const int MaxLogLines = 3000;
    private const int MaxAutoRestarts = 3;
    /// <summary>Exit code of a server that wants to be started again (ticketing-system/helpers/demo.js).</summary>
    private const int RestartRequestedExitCode = 75;
    private static readonly TimeSpan AutoRestartWindow = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan AutoRestartDelay = TimeSpan.FromSeconds(5);
    private static readonly Regex AnsiEscape = new(@"\x1B\[[0-?]*[ -/]*[@-~]", RegexOptions.Compiled);

    private readonly SynchronizationContext _ui;
    private readonly string _workingDir;
    private readonly string _logDir;
    private readonly object _logLock = new();
    private readonly LinkedList<string> _logLines = new();
    private readonly List<DateTime> _recentAutoRestarts = new();

    private Process? _process;
    private StreamWriter? _logWriter;
    private DateTime _launchedAt;
    private bool _stopRequested;
    private bool _busy;

    public ManagedService(ServiceDefinition definition, string rootDir, string logDir, SynchronizationContext ui)
    {
        Def = definition;
        _ui = ui;
        _workingDir = Path.Combine(rootDir, definition.Dir);
        _logDir = logDir;
        if (IsWindowsService)
            _tailTimer = new System.Threading.Timer(_ => TailServiceLog(), null, TimeSpan.Zero, TimeSpan.FromSeconds(1));
    }

    public ServiceDefinition Def { get; }
    public ServiceState State { get; private set; } = ServiceState.Stopped;
    public DateTime? UpSince { get; private set; }
    public int AutoRestartCount { get; private set; }

    public bool IsOwnedAndAlive => _process is { HasExited: false };
    public int? Pid => IsOwnedAndAlive ? _process!.Id : null;
    public bool IsUp => State is ServiceState.Running or ServiceState.External;
    public string LogFilePath => Path.Combine(_logDir, $"{Def.LogName ?? Def.Key}_{DateTime.Now:yyyy-MM-dd}.log");

    /// <summary>Runs as a Windows service: started and stopped through Windows, not by the tray.</summary>
    public bool IsWindowsService => !string.IsNullOrEmpty(Def.WindowsService);

    public bool CanStart => !_busy && (IsWindowsService
        ? State is ServiceState.Stopped or ServiceState.Crashed
        : !IsOwnedAndAlive && State is not (ServiceState.External or ServiceState.Starting or ServiceState.Stopping));

    public bool CanStop => !_busy && State != ServiceState.Stopping && (IsWindowsService
        ? State is not ServiceState.Stopped
        : IsOwnedAndAlive || State == ServiceState.External);

    /// <summary>(service, oldState, newState)</summary>
    public event Action<ManagedService, ServiceState, ServiceState>? StateChanged;
    public event Action<ManagedService, string>? LogLineAdded;
    public event Action<ManagedService>? AutoRestartGaveUp;

    public string[] GetLogSnapshot()
    {
        lock (_logLock) return _logLines.ToArray();
    }

    public void Start()
    {
        if (IsWindowsService)
        {
            _ = ControlWindowsServiceAsync(start: true);
            return;
        }
        if (_busy || IsOwnedAndAlive || State == ServiceState.External) return;

        if (!Directory.Exists(_workingDir))
        {
            AppendLog($"[tray] Folder not found: {_workingDir}");
            SetState(ServiceState.Crashed);
            return;
        }

        _stopRequested = false;
        OpenLogWriter();

        // npm/npx are .cmd files: run everything through cmd.exe.
        var psi = new ProcessStartInfo("cmd.exe", $"/d /s /c \"{Def.Command}\"")
        {
            WorkingDirectory = _workingDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            // Keep stdin open: react-scripts exits as soon as its stdin closes.
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        psi.Environment["PORT"] = Def.Port.ToString();
        psi.Environment["FORCE_COLOR"] = "0";
        psi.Environment["NO_COLOR"] = "1";
        foreach (var (key, value) in Def.Env) psi.Environment[key] = value;

        var process = new Process { StartInfo = psi, EnableRaisingEvents = true };
        process.OutputDataReceived += (_, e) => { if (e.Data != null) AppendLog(e.Data); };
        process.ErrorDataReceived += (_, e) => { if (e.Data != null) AppendLog(e.Data); };
        process.Exited += (_, _) => _ui.Post(_ => OnProcessExited(process), null);

        try
        {
            process.Start();
        }
        catch (Exception ex)
        {
            AppendLog($"[tray] Failed to start: {ex.Message}");
            process.Dispose();
            SetState(ServiceState.Crashed);
            return;
        }

        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        _process = process;
        _launchedAt = DateTime.Now;
        AppendLog($"[tray] Started \"{Def.Command}\" in {_workingDir} (PID {process.Id})");
        SetState(ServiceState.Starting);
    }

    /// <summary>Stops our process tree and anything else listening on the service port.</summary>
    public async Task StopAsync()
    {
        if (IsWindowsService)
        {
            await ControlWindowsServiceAsync(start: false);
            return;
        }
        if (_busy) return;
        _busy = true;
        _stopRequested = true;
        SetState(ServiceState.Stopping);

        try
        {
            var process = _process;
            if (process is { HasExited: false })
            {
                try { process.Kill(entireProcessTree: true); } catch { /* already exiting */ }
                try { await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(10)); } catch { /* timed out */ }
            }

            // Orphaned children or an instance started outside the tray
            foreach (var pid in await Task.Run(() => PortProbe.FindListeningPids(Def.Port)))
                await Task.Run(() => PortProbe.KillTree(pid));

            for (var i = 0; i < 20 && await PortProbe.IsListeningAsync(Def.Port); i++)
                await Task.Delay(500);

            AppendLog("[tray] Stopped");
        }
        finally
        {
            _process = null;
            UpSince = null;
            _busy = false;
            SetState(ServiceState.Stopped);
        }
    }

    /// <summary>Restart; for an external instance this takes it over.</summary>
    public async Task RestartAsync()
    {
        await StopAsync();
        Start();
    }

    /// <summary>Called by the monitor with the latest port check (UI thread).</summary>
    public void ApplyProbe(bool portOpen)
    {
        if (_busy) return;
        if (IsWindowsService)
        {
            ApplyWindowsServiceProbe(portOpen);
            return;
        }

        if (IsOwnedAndAlive)
        {
            if (portOpen)
                SetState(ServiceState.Running);
            else if (State == ServiceState.Running ||
                     DateTime.Now - _launchedAt > TimeSpan.FromSeconds(Def.StartupTimeoutSeconds))
                SetState(ServiceState.NotResponding);
            else
                SetState(ServiceState.Starting);
        }
        else if (portOpen)
        {
            SetState(ServiceState.External);
        }
        else if (State is ServiceState.External or ServiceState.Running or ServiceState.NotResponding)
        {
            // An external instance went away
            SetState(ServiceState.Stopped);
        }
    }

    private void OnProcessExited(Process process)
    {
        if (!ReferenceEquals(process, _process)) return;

        int? code = null;
        try { code = process.ExitCode; } catch { /* unavailable */ }
        AppendLog($"[tray] Process exited (code {code?.ToString() ?? "?"})");
        _process = null;
        process.Dispose();

        if (_stopRequested || _busy) return; // StopAsync sets the final state

        UpSince = null;
        if (code == RestartRequestedExitCode)
        {
            // The server asked for it (demo mode switched on or off): start again now, not a crash
            AppendLog("[tray] Restart requested by the server");
            SetState(ServiceState.Stopped);
            Start();
            return;
        }
        SetState(ServiceState.Crashed);
        if (Def.AutoRestart) ScheduleAutoRestart();
    }

    private void ScheduleAutoRestart()
    {
        var now = DateTime.Now;
        _recentAutoRestarts.RemoveAll(t => now - t > AutoRestartWindow);
        if (_recentAutoRestarts.Count >= MaxAutoRestarts)
        {
            AppendLog($"[tray] Crashed {MaxAutoRestarts} times in {AutoRestartWindow.TotalMinutes:0} minutes; not restarting again.");
            AutoRestartGaveUp?.Invoke(this);
            return;
        }

        _recentAutoRestarts.Add(now);
        AutoRestartCount++;
        AppendLog($"[tray] Restarting in {AutoRestartDelay.TotalSeconds:0}s (attempt {_recentAutoRestarts.Count}/{MaxAutoRestarts})");

        _ = Task.Delay(AutoRestartDelay).ContinueWith(_ => _ui.Post(_ =>
        {
            if (State == ServiceState.Crashed && !_stopRequested) Start();
        }, null));
    }

    // ---------- Windows service ----------

    private async Task ControlWindowsServiceAsync(bool start)
    {
        if (_busy) return;
        _busy = true;
        SetState(start ? ServiceState.Starting : ServiceState.Stopping);
        AppendLog($"[tray] {(start ? "Starting" : "Stopping")} the Windows service {Def.WindowsService}…", toFile: false);
        var error = start
            ? await WindowsServiceControl.StartAsync(Def.WindowsService!)
            : await WindowsServiceControl.StopAsync(Def.WindowsService!);
        if (error != null) AppendLog($"[tray] {error}", toFile: false);
        if (start) _launchedAt = DateTime.Now;
        _busy = false;
        ApplyWindowsServiceProbe(await PortProbe.IsListeningAsync(Def.Port));
    }

    private void ApplyWindowsServiceProbe(bool portOpen)
    {
        var status = WindowsServiceControl.Status(Def.WindowsService!);
        switch (status)
        {
            case null:
            case System.ServiceProcess.ServiceControllerStatus.Stopped:
                SetState(ServiceState.Stopped);
                break;
            case System.ServiceProcess.ServiceControllerStatus.StopPending:
                SetState(ServiceState.Stopping);
                break;
            case System.ServiceProcess.ServiceControllerStatus.Running when portOpen:
                SetState(ServiceState.Running);
                break;
            default:
                // Service running (or starting) but the port is closed: node is starting or restarting
                if (State is ServiceState.Stopped or ServiceState.Stopping) _launchedAt = DateTime.Now;
                SetState(State == ServiceState.Running ||
                         DateTime.Now - _launchedAt > TimeSpan.FromSeconds(Def.StartupTimeoutSeconds)
                    ? ServiceState.NotResponding
                    : ServiceState.Starting);
                break;
        }
    }

    private readonly System.Threading.Timer? _tailTimer;
    private string? _tailPath;
    private long _tailPos;
    private int _tailing;

    /// <summary>Shows the lines the service writes to its log file (already time-stamped).</summary>
    private void TailServiceLog()
    {
        if (Interlocked.Exchange(ref _tailing, 1) == 1) return;
        try
        {
            var path = LogFilePath;
            if (!File.Exists(path)) return;
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            if (path != _tailPath)
            {
                // New file (first run or a new day): start with its last 64 KB
                _tailPath = path;
                _tailPos = Math.Max(0, fs.Length - 64 * 1024);
            }
            if (fs.Length < _tailPos) _tailPos = 0;
            if (fs.Length == _tailPos) return;
            fs.Seek(_tailPos, SeekOrigin.Begin);
            using var reader = new StreamReader(fs, Encoding.UTF8);
            var text = reader.ReadToEnd();
            var end = text.LastIndexOf('\n');
            if (end < 0) return; // wait for a full line
            _tailPos += Encoding.UTF8.GetByteCount(text[..(end + 1)]);
            foreach (var line in text[..end].Split('\n'))
                AddLogLine(line.TrimEnd('\r'));
        }
        catch
        {
            // file being rolled or not readable yet
        }
        finally
        {
            Interlocked.Exchange(ref _tailing, 0);
        }
    }

    private void SetState(ServiceState next)
    {
        if (next == State) return;
        var previous = State;
        State = next;

        if (next is ServiceState.Running or ServiceState.External)
            UpSince ??= DateTime.Now;
        else if (next is not ServiceState.NotResponding)
            UpSince = null;

        StateChanged?.Invoke(this, previous, next);
    }

    private void AppendLog(string raw, bool toFile = true)
    {
        var line = $"{DateTime.Now:HH:mm:ss}  {AnsiEscape.Replace(raw, "")}";
        AddLogLine(line, toFile);
    }

    private void AddLogLine(string line, bool toFile = false)
    {
        lock (_logLock)
        {
            _logLines.AddLast(line);
            while (_logLines.Count > MaxLogLines) _logLines.RemoveFirst();
            if (toFile)
            {
                try { _logWriter?.WriteLine(line); } catch { /* disk issue: keep running */ }
            }
        }
        _ui.Post(_ => LogLineAdded?.Invoke(this, line), null);
    }

    private void OpenLogWriter()
    {
        lock (_logLock)
        {
            if (_logWriter != null) return;
            try
            {
                Directory.CreateDirectory(_logDir);
                var stream = new FileStream(LogFilePath, FileMode.Append, FileAccess.Write, FileShare.ReadWrite);
                _logWriter = new StreamWriter(stream, new UTF8Encoding(false)) { AutoFlush = true };
            }
            catch
            {
                _logWriter = null; // logging to file is best effort
            }
        }
    }

    public void Dispose()
    {
        _tailTimer?.Dispose();
        lock (_logLock)
        {
            _logWriter?.Dispose();
            _logWriter = null;
        }
        _process?.Dispose();
    }
}
