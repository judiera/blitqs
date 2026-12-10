using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;

namespace BlitQSService;

/// <summary>Runs node.exe blitqs2_server.js and starts it again when it exits, waiting longer after each
/// quick failure (2 s up to 1 min). A run that lasted 10 minutes resets the wait.</summary>
public sealed class NodeServerWorker : BackgroundService
{
    private static readonly int[] RetryDelaysSeconds = { 2, 5, 10, 30, 60 };
    private static readonly TimeSpan StableRun = TimeSpan.FromMinutes(10);
    private static readonly Regex AnsiEscape = new(@"\x1B\[[0-?]*[ -/]*[@-~]", RegexOptions.Compiled);

    private readonly ServerOptions _options;
    private readonly DailyLog _log;
    private readonly ILogger<NodeServerWorker> _logger;
    private readonly KillOnCloseJob? _job;

    public NodeServerWorker(ServerOptions options, DailyLog log, ILogger<NodeServerWorker> logger)
    {
        _options = options;
        _log = log;
        _logger = logger;
        try
        {
            _job = new KillOnCloseJob();
        }
        catch (Exception ex)
        {
            _log.Write($"[service] Warning: no job object ({ex.Message}); node.exe may outlive the service if it is killed.");
        }
    }

    public override void Dispose()
    {
        _job?.Dispose();
        base.Dispose();
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _log.Write($"[service] {BlitQSBuild.Full}: server service starting. Program: {_options.Root}  Data: {_options.DataDir}");
        var failures = 0;

        while (!stoppingToken.IsCancellationRequested)
        {
            var problems = _options.Problems().ToList();
            int? exitCode = null;
            var started = DateTime.UtcNow;

            if (problems.Count > 0)
            {
                foreach (var p in problems) _log.Write($"[service] {p}");
                _logger.LogError("BlitQS Server cannot start: {Problems}", string.Join("; ", problems));
            }
            else
            {
                exitCode = await RunNodeAsync(stoppingToken);
            }

            if (stoppingToken.IsCancellationRequested) break;

            failures = DateTime.UtcNow - started > StableRun ? 1 : failures + 1;
            var delay = RetryDelaysSeconds[Math.Min(failures, RetryDelaysSeconds.Length) - 1];
            _log.Write(exitCode.HasValue
                ? $"[service] Server stopped (exit code {exitCode}). Starting it again in {delay} s."
                : $"[service] Trying again in {delay} s.");
            try
            {
                await Task.Delay(TimeSpan.FromSeconds(delay), stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }

        _log.Write("[service] BlitQS Server service stopped.");
    }

    private async Task<int?> RunNodeAsync(CancellationToken stoppingToken)
    {
        var psi = new ProcessStartInfo(_options.NodeExe, "blitqs2_server.js")
        {
            WorkingDirectory = _options.ServerDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        psi.Environment["BLITQS_DATA_DIR"] = _options.DataDir;
        psi.Environment["SERVE_APPS"] = "1";
        psi.Environment["APPS_DIR"] = _options.AppsDir;
        psi.Environment["NODE_ENV"] = "production";
        psi.Environment["NO_COLOR"] = "1";
        psi.Environment["FORCE_COLOR"] = "0";

        using var process = new Process { StartInfo = psi };
        process.OutputDataReceived += (_, e) => { if (e.Data != null) _log.Write(AnsiEscape.Replace(e.Data, "")); };
        process.ErrorDataReceived += (_, e) => { if (e.Data != null) _log.Write(AnsiEscape.Replace(e.Data, "")); };

        try
        {
            process.Start();
        }
        catch (Exception ex)
        {
            _log.Write($"[service] Could not start node.exe: {ex.Message}");
            return null;
        }

        try
        {
            _job?.Add(process); // node.exe ends with this process, even if the service is killed
        }
        catch (Exception ex)
        {
            _log.Write($"[service] Warning: could not attach node.exe to the job object: {ex.Message}");
        }

        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        _log.Write($"[service] Server started (PID {process.Id}).");

        using (stoppingToken.Register(() =>
        {
            _log.Write("[service] Stopping the server.");
            try { process.Kill(entireProcessTree: true); } catch { /* already gone */ }
        }))
        {
            await process.WaitForExitAsync(CancellationToken.None);
        }

        process.WaitForExit(); // flush the last output lines
        return process.ExitCode;
    }
}
