using System.Diagnostics;

namespace BlitQSTray;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        // Started elevated from the tray menu "Database connection…": only that window, beside the running tray
        if (args.Contains("--database", StringComparer.OrdinalIgnoreCase))
        {
            ApplicationConfiguration.Initialize();
            var target = DatabaseTarget.ForWindowsService();
            if (target == null)
            {
                MessageBox.Show("The Windows service BlitQS Server is not installed.", "BlitQS Tray",
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            Application.Run(new DatabaseForm(target));
            return;
        }

        using var mutex = new Mutex(initiallyOwned: true, @"Local\BlitQSTray.SingleInstance", out var isFirstInstance);
        if (!isFirstInstance)
        {
            MessageBox.Show("BlitQS Tray is already running. Look for its icon in the notification area.",
                "BlitQS Tray", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        ApplicationConfiguration.Initialize();
        StartupRegistration.MigrateOldEntry();

        AppConfig config;
        try
        {
            config = AppConfig.LoadOrCreate();
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Could not read the configuration file:\n{AppConfig.ConfigPath}\n\n{ex.Message}",
                "BlitQS Tray", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        var root = config.ResolveRoot();
        if (root == null)
        {
            MessageBox.Show(
                "Could not find the BlitQS folder (the one containing ticketing-system and admin-interface).\n\n" +
                $"Set \"rootDir\" in:\n{AppConfig.ConfigPath}\n\nThe file will open now.",
                "BlitQS Tray", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Process.Start(new ProcessStartInfo("notepad.exe", $"\"{AppConfig.ConfigPath}\"") { UseShellExecute = true });
            return;
        }

        Application.Run(new TrayContext(config, root));
    }
}
