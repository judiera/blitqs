using System.Diagnostics;
using System.Net.Sockets;

namespace BlitQSTray;

internal static class PortProbe
{
    /// <summary>True if something accepts TCP connections on localhost:port (IPv4 or IPv6).</summary>
    public static async Task<bool> IsListeningAsync(int port, int timeoutMs = 600)
    {
        foreach (var (host, family) in new[] { ("127.0.0.1", AddressFamily.InterNetwork), ("::1", AddressFamily.InterNetworkV6) })
        {
            using var client = new TcpClient(family);
            using var cts = new CancellationTokenSource(timeoutMs);
            try
            {
                await client.ConnectAsync(host, port, cts.Token);
                return true;
            }
            catch
            {
                // refused / timed out: try the next address family
            }
        }
        return false;
    }

    /// <summary>PIDs of processes LISTENING on exactly this local port (never clients connected to it).</summary>
    public static List<int> FindListeningPids(int port)
    {
        var pids = new HashSet<int>();
        try
        {
            var psi = new ProcessStartInfo("netstat", "-ano")
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                CreateNoWindow = true,
            };
            using var netstat = Process.Start(psi)!;
            var output = netstat.StandardOutput.ReadToEnd();
            netstat.WaitForExit(5000);

            foreach (var line in output.Split('\n'))
            {
                // TCP  <local addr:port>  <foreign>  LISTENING  <pid>
                var cols = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (cols.Length < 5 || cols[0] != "TCP" ||
                    !cols[3].StartsWith("LISTEN", StringComparison.OrdinalIgnoreCase))
                    continue;

                var local = cols[1];
                var localPort = local[(local.LastIndexOf(':') + 1)..];
                if (localPort == port.ToString() && int.TryParse(cols[4], out var pid) && pid > 0)
                    pids.Add(pid);
            }
        }
        catch
        {
            // netstat unavailable: nothing to report
        }
        return pids.ToList();
    }

    public static void KillTree(int pid)
    {
        if (pid == Environment.ProcessId) return;
        try
        {
            using var process = Process.GetProcessById(pid);
            process.Kill(entireProcessTree: true);
        }
        catch
        {
            // already gone or access denied
        }
    }
}
