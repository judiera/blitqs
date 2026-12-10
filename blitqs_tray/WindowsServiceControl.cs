using System.ComponentModel;
using System.Diagnostics;
using System.ServiceProcess;

namespace BlitQSTray;

/// <summary>Start, stop and query a Windows service. The installer lets signed-in users start and stop
/// "BlitQS Server"; when that right is missing, the command is run through an administrator prompt.</summary>
public static class WindowsServiceControl
{
    public const string BlitQSServer = "BlitQSServer";

    public static bool IsInstalled(string name) => Status(name) != null;

    /// <summary>Current status, or null when the service is not installed.</summary>
    public static ServiceControllerStatus? Status(string name)
    {
        try
        {
            using var sc = new ServiceController(name);
            return sc.Status;
        }
        catch (InvalidOperationException)
        {
            return null;
        }
    }

    /// <summary>Returns an error message, or null on success.</summary>
    public static async Task<string?> StartAsync(string name) => await RunAsync(name, start: true);

    public static async Task<string?> StopAsync(string name) => await RunAsync(name, start: false);

    private static Task<string?> RunAsync(string name, bool start) => Task.Run(() =>
    {
        var target = start ? ServiceControllerStatus.Running : ServiceControllerStatus.Stopped;
        if (!IsInstalled(name))
            return $"The Windows service {name} is not installed. Run the BlitQS installer again, or tools\\setup-server.ps1 as administrator.";
        try
        {
            using var sc = new ServiceController(name);
            if (sc.Status == target) return null;
            if (start) sc.Start(); else sc.Stop();
            sc.WaitForStatus(target, TimeSpan.FromSeconds(30));
            return null;
        }
        catch (InvalidOperationException ex) when (ex.InnerException is Win32Exception { NativeErrorCode: 5 })
        {
            return Elevated(name, start, target);
        }
        catch (System.ServiceProcess.TimeoutException)
        {
            return $"The service did not {(start ? "start" : "stop")} within 30 s.";
        }
        catch (Exception ex)
        {
            return ex.InnerException?.Message ?? ex.Message;
        }
    });

    /// <summary>No right to control the service: ask Windows for administrator rights (UAC prompt).</summary>
    private static string? Elevated(string name, bool start, ServiceControllerStatus target)
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo("sc.exe", $"{(start ? "start" : "stop")} {name}")
            {
                UseShellExecute = true,
                Verb = "runas",
                WindowStyle = ProcessWindowStyle.Hidden,
            });
            p?.WaitForExit();
            using var sc = new ServiceController(name);
            sc.WaitForStatus(target, TimeSpan.FromSeconds(30));
            return null;
        }
        catch (Win32Exception ex) when (ex.NativeErrorCode == 1223)
        {
            return "Cancelled: administrator rights are needed to control the service.";
        }
        catch (Exception ex)
        {
            return ex.Message;
        }
    }
}
