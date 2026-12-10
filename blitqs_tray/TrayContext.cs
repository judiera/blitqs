using System.Diagnostics;

namespace BlitQSTray;

/// <summary>Notification-area app: owns the services, the tray icon/menu and the status window.</summary>
internal sealed class TrayContext : ApplicationContext
{
    private static readonly TimeSpan ProbeInterval = TimeSpan.FromSeconds(3);

    private readonly AppConfig _config;
    private readonly string _rootDir;
    private readonly SynchronizationContext _ui;
    private List<ManagedService> _services;
    private readonly NotifyIcon _tray;
    private readonly ContextMenuStrip _menu;
    private readonly CancellationTokenSource _shutdown = new();
    private readonly HashSet<ManagedService> _alerted = new();
    private MainForm? _window;
    private bool _exiting;

    public TrayContext(AppConfig config, string rootDir)
    {
        _config = config;
        _rootDir = rootDir;
        if (_config.Reconcile(rootDir)) _config.Save();

        _menu = new ContextMenuStrip { ShowImageMargin = true };
        // Creating the first control installs the WinForms SynchronizationContext
        if (SynchronizationContext.Current is not WindowsFormsSynchronizationContext)
            SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
        _ui = SynchronizationContext.Current!;

        _services = CreateServices();

        _menu.Opening += (_, _) => BuildMenu();

        _tray = new NotifyIcon
        {
            Icon = TrayIcons.AppIcon(TrayIcons.Gray),
            Text = BlitQSBuild.Label,
            ContextMenuStrip = _menu,
            Visible = true,
        };
        _tray.DoubleClick += (_, _) => ShowWindow();

        // Runs once the message loop is up
        _ui.Post(_ => OnLoaded(), null);
    }

    private async void OnLoaded()
    {
        // First check: find services already running (e.g. started by start-all.ps1)
        await ProbeAllAsync();

        var external = _services.Where(s => s.State == ServiceState.External).ToList();
        if (external.Count > 0)
        {
            Notify("Some services were already running",
                $"{string.Join(", ", external.Select(s => s.Def.Name))} run outside BlitQS Tray. Use Restart to manage them here.",
                ToolTipIcon.Info);
        }

        if (_config.StartAllOnLaunch) StartAll();

        _ = MonitorLoopAsync(_shutdown.Token);
    }

    // ---------- Monitoring ----------

    private async Task MonitorLoopAsync(CancellationToken token)
    {
        using var timer = new PeriodicTimer(ProbeInterval);
        try
        {
            while (await timer.WaitForNextTickAsync(token))
                await ProbeAllAsync();
        }
        catch (OperationCanceledException)
        {
            // shutting down
        }
    }

    private async Task ProbeAllAsync()
    {
        var services = _services; // the list is replaced when the mode changes
        var results = await Task.WhenAll(services.Select(s => PortProbe.IsListeningAsync(s.Def.Port)));
        if (!ReferenceEquals(services, _services)) return;
        for (var i = 0; i < services.Count; i++) services[i].ApplyProbe(results[i]);
        UpdateTrayIcon();
    }

    private void OnServiceStateChanged(ManagedService service, ServiceState previous, ServiceState next)
    {
        UpdateTrayIcon();
        if (!_config.Notifications || _exiting) return;

        var name = service.Def.Name;
        switch (next)
        {
            case ServiceState.Crashed:
                _alerted.Add(service);
                Notify($"{name} stopped unexpectedly",
                    service.Def.AutoRestart ? "Restarting it automatically…" : "Open BlitQS Tray to restart it.",
                    ToolTipIcon.Error);
                break;

            case ServiceState.NotResponding:
                _alerted.Add(service);
                Notify($"{name} is not responding", $"Nothing answers on port {service.Def.Port}.", ToolTipIcon.Warning);
                break;

            case ServiceState.Stopped when previous is ServiceState.Running or ServiceState.External or ServiceState.NotResponding:
                // Went down without a Stop from us (Stopping -> Stopped is a requested stop)
                _alerted.Add(service);
                Notify($"{name} stopped", $"Port {service.Def.Port} is no longer answering.", ToolTipIcon.Warning);
                break;

            case ServiceState.Running or ServiceState.External when _alerted.Remove(service):
                Notify($"{name} is running again", $"Port {service.Def.Port} is answering.", ToolTipIcon.Info);
                break;
        }
    }

    private void UpdateTrayIcon()
    {
        var expected = _services.Where(s => s.Def.AutoStart).ToList();
        var upCount = _services.Count(s => s.IsUp);

        Color color;
        if (_services.Any(s => s.State is ServiceState.Crashed or ServiceState.NotResponding))
            color = TrayIcons.Red;
        else if (_services.Any(s => s.State is ServiceState.Starting or ServiceState.Stopping))
            color = TrayIcons.Blue;
        else if (upCount == 0)
            color = TrayIcons.Gray;
        else if (expected.All(s => s.IsUp))
            color = TrayIcons.Green;
        else
            color = TrayIcons.Amber;

        _tray.Icon = TrayIcons.AppIcon(color);
        var text = $"{BlitQSBuild.Label}\n{upCount}/{_services.Count} services running";
        _tray.Text = text.Length > 127 ? text[..127] : text;
    }

    private void Notify(string title, string text, ToolTipIcon icon)
    {
        if (_config.Notifications) _tray.ShowBalloonTip(5000, title, text, icon);
    }

    private List<ManagedService> CreateServices()
    {
        var logDir = AppConfig.LogDir(_rootDir);
        var services = _config.Services.Select(def => new ManagedService(def, _rootDir, logDir, _ui)).ToList();
        foreach (var service in services)
        {
            service.StateChanged += OnServiceStateChanged;
            service.AutoRestartGaveUp += s =>
                Notify($"{s.Def.Name} keeps crashing", "Automatic restarts stopped. Open BlitQS Tray to see its log.", ToolTipIcon.Error);
        }
        return services;
    }

    // ---------- Mode ----------

    /// <summary>Development: one dev server per app. Production: one server process serving the built apps.</summary>
    private async void SwitchMode(string mode)
    {
        if (_config.Mode == mode) return;

        if (mode == AppConfig.Production)
        {
            var missing = AppConfig.MissingBuilds(_rootDir);
            if (missing.Count > 0)
            {
                MessageBox.Show(
                    "The apps are not built yet:\n\n" + string.Join("\n", missing) +
                    "\n\nRun build-apps.ps1 in the BlitQS folder, then choose Production again.",
                    "BlitQS Tray", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
        }

        var label = mode == AppConfig.Production ? "Production" : "Development";
        var answer = MessageBox.Show(
            $"Switch to {label} mode?\n\nBlitQS Tray stops the services it runs, replaces the service list with the " +
            $"{label.ToLowerInvariant()} one and starts it.",
            "BlitQS Tray", MessageBoxButtons.OKCancel, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
        if (answer != DialogResult.OK) return;

        await Task.WhenAll(_services.Where(s => s.IsOwnedAndAlive).Select(s => s.StopAsync()));
        _window?.Close();
        _window = null;
        foreach (var service in _services) service.Dispose();
        _alerted.Clear();

        _config.Mode = mode;
        _config.Services = AppConfig.DefaultServices(mode, _rootDir);
        _config.Save();
        _services = CreateServices();

        await ProbeAllAsync();
        var external = _services.Where(s => s.State == ServiceState.External).Select(s => $"{s.Def.Name} (port {s.Def.Port})").ToList();
        if (external.Count > 0)
            Notify("Ports still in use",
                $"{string.Join(", ", external)}: something else still listens there. Stop it, then use Restart.",
                ToolTipIcon.Warning);
        StartAll();
    }

    // ---------- Commands ----------

    public IReadOnlyList<ManagedService> Services => _services;
    public string RootDir => _rootDir;

    public void StartAll()
    {
        foreach (var service in _services.Where(s => s.Def.AutoStart))
            service.Start(); // no-op if already running or external
    }

    public async Task StopAllAsync() => await Task.WhenAll(_services.Select(s => s.StopAsync()));

    public async Task RestartAllAsync()
    {
        await StopAllAsync();
        StartAll();
    }

    public void OpenUrl(ManagedService service)
    {
        var url = service.Def.OpenUrl ?? $"http://localhost:{service.Def.Port}";
        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    public void OpenLogsFolder()
    {
        var dir = AppConfig.LogDir(_rootDir);
        Directory.CreateDirectory(dir);
        Process.Start(new ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true });
    }

    /// <summary>The Windows service's settings are readable by administrators only: the window then opens in an
    /// elevated copy of the tray (one UAC prompt). The source-folder server is edited and restarted here.</summary>
    public void OpenDatabaseSettings()
    {
        var backend = _services.FirstOrDefault(s => s.Def.Key == "backend");
        if (backend == null || backend.IsWindowsService)
        {
            try
            {
                Process.Start(new ProcessStartInfo(Environment.ProcessPath!, "--database") { UseShellExecute = true, Verb = "runas" });
            }
            catch (System.ComponentModel.Win32Exception ex) when (ex.NativeErrorCode == 1223)
            {
                // UAC prompt cancelled
            }
            return;
        }

        var target = DatabaseTarget.ForSourceFolder(_rootDir, async () =>
        {
            if (backend.State is ServiceState.Stopped or ServiceState.Crashed)
                return "it is not running; start it from BlitQS Tray.";
            await backend.RestartAsync();
            return null;
        });
        if (!File.Exists(target.EnvPath))
        {
            MessageBox.Show($"{target.EnvPath} does not exist yet. Copy .env.example to .env first.", "BlitQS Tray",
                MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        using var form = new DatabaseForm(target);
        form.ShowDialog();
    }

    public void ShowWindow(ManagedService? select = null)
    {
        if (_window == null || _window.IsDisposed) _window = new MainForm(this);
        _window.ShowAndActivate(select);
    }

    // ---------- Menu ----------

    private void BuildMenu()
    {
        _menu.Items.Clear();

        var open = new ToolStripMenuItem("Open status && logs…", null, (_, _) => ShowWindow());
        open.Font = new Font(open.Font, FontStyle.Bold);
        _menu.Items.Add(open);
        _menu.Items.Add(new ToolStripSeparator());

        foreach (var service in _services)
        {
            var s = service;
            var item = new ToolStripMenuItem($"{s.Def.Name}   ({TrayIcons.Describe(s.State)})")
            {
                Image = TrayIcons.Dot(TrayIcons.ColorFor(s.State)),
            };
            item.DropDownItems.Add(new ToolStripMenuItem("Start", null, (_, _) => s.Start()) { Enabled = s.CanStart });
            item.DropDownItems.Add(new ToolStripMenuItem("Stop", null, async (_, _) => await s.StopAsync()) { Enabled = s.CanStop });
            item.DropDownItems.Add(new ToolStripMenuItem(
                s.State == ServiceState.External ? "Restart (take over)" : "Restart", null, async (_, _) => await s.RestartAsync())
            {
                Enabled = s.State != ServiceState.Stopping,
            });
            item.DropDownItems.Add(new ToolStripSeparator());
            item.DropDownItems.Add(new ToolStripMenuItem("Open in browser", null, (_, _) => OpenUrl(s)) { Enabled = s.IsUp });
            item.DropDownItems.Add(new ToolStripMenuItem("Show log", null, (_, _) => ShowWindow(s)));
            _menu.Items.Add(item);
        }

        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(new ToolStripMenuItem("Start all", null, (_, _) => StartAll()));
        _menu.Items.Add(new ToolStripMenuItem("Stop all", null, async (_, _) => await StopAllAsync()));
        _menu.Items.Add(new ToolStripMenuItem("Restart all", null, async (_, _) => await RestartAllAsync()));
        _menu.Items.Add(new ToolStripSeparator());

        // Production: the backend serves the admin app, and its OpenUrl points there
        var admin = _services.FirstOrDefault(s => s.Def.Key == "admin")
            ?? (_config.IsProduction ? _services.FirstOrDefault(s => s.Def.Key == "backend") : null);
        if (admin != null)
            _menu.Items.Add(new ToolStripMenuItem("Open admin interface", null, (_, _) => OpenUrl(admin)) { Enabled = admin.IsUp });

        if (!AppConfig.IsPackage(_rootDir))
        {
            var mode = new ToolStripMenuItem($"Mode: {(_config.IsProduction ? "Production" : "Development")}");
            mode.DropDownItems.Add(new ToolStripMenuItem("Production (built apps, one server process)", null,
                (_, _) => SwitchMode(AppConfig.Production)) { Checked = _config.IsProduction });
            mode.DropDownItems.Add(new ToolStripMenuItem("Development (one dev server per app)", null,
                (_, _) => SwitchMode(AppConfig.Development)) { Checked = !_config.IsProduction });
            _menu.Items.Add(mode);
        }
        _menu.Items.Add(new ToolStripMenuItem("Open logs folder", null, (_, _) => OpenLogsFolder()));
        _menu.Items.Add(new ToolStripMenuItem("Database connection…", null, (_, _) => OpenDatabaseSettings()));
        _menu.Items.Add(new ToolStripMenuItem("Edit configuration…", null, (_, _) =>
            Process.Start(new ProcessStartInfo("notepad.exe", $"\"{AppConfig.ConfigPath}\"") { UseShellExecute = true })));

        var autostart = new ToolStripMenuItem("Launch at Windows login") { Checked = StartupRegistration.IsEnabled() };
        autostart.Click += (_, _) =>
        {
            try
            {
                StartupRegistration.SetEnabled(!autostart.Checked);
            }
            catch (Exception ex)
            {
                MessageBox.Show($"Could not change the startup setting:\n{ex.Message}", "BlitQS Tray",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        };
        _menu.Items.Add(autostart);

        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(new ToolStripMenuItem(BlitQSBuild.Full) { Enabled = false });
        _menu.Items.Add(new ToolStripMenuItem("Exit", null, (_, _) => RequestExit()));
    }

    // ---------- Exit ----------

    private async void RequestExit()
    {
        if (_exiting) return;

        var anyRunning = _services.Any(s => s.IsOwnedAndAlive);
        if (anyRunning)
        {
            var answer = MessageBox.Show(
                "Exiting BlitQS Tray stops all the BlitQS services it started.\n\nExit now?",
                "BlitQS Tray", MessageBoxButtons.OKCancel, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
            if (answer != DialogResult.OK) return;
        }

        _exiting = true;
        _tray.Text = "BlitQS Tray: stopping services…";
        _shutdown.Cancel();
        // Only stop what we own; leave external instances alone
        await Task.WhenAll(_services.Where(s => s.IsOwnedAndAlive).Select(s => s.StopAsync()));

        _window?.Close();
        _tray.Visible = false;
        _tray.Dispose();
        foreach (var service in _services) service.Dispose();
        ExitThread();
    }

    public void ExitFromWindow() => RequestExit();

    public bool IsExiting => _exiting;
}
