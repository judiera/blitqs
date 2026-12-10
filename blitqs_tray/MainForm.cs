namespace BlitQSTray;

/// <summary>Status &amp; logs window. Closing it hides it back to the tray.</summary>
internal sealed class MainForm : Form
{
    private const int MaxLogTextLength = 1_500_000;

    private readonly TrayContext _app;
    private readonly ListView _list;
    private readonly TextBox _log;
    private readonly Label _logTitle;
    private readonly CheckBox _autoScroll;
    private readonly ToolStripButton _startBtn, _stopBtn, _restartBtn, _openBtn;
    private readonly System.Windows.Forms.Timer _refreshTimer;
    private ManagedService? _selected;

    public MainForm(TrayContext app)
    {
        _app = app;
        Text = $"BlitQS Tray: services · {BlitQSBuild.Version} build {BlitQSBuild.Build}";
        Icon = TrayIcons.AppIcon(TrayIcons.Blue);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(980, 680);
        MinimumSize = new Size(720, 480);
        Font = new Font("Segoe UI", 9F);

        // --- Toolbar ---
        var toolbar = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden, Padding = new Padding(6, 2, 6, 2), RenderMode = ToolStripRenderMode.System };
        _startBtn = new ToolStripButton("Start", null, (_, _) => _selected?.Start());
        _stopBtn = new ToolStripButton("Stop", null, async (_, _) => { if (_selected != null) await _selected.StopAsync(); });
        _restartBtn = new ToolStripButton("Restart", null, async (_, _) => { if (_selected != null) await _selected.RestartAsync(); });
        _openBtn = new ToolStripButton("Open in browser", null, (_, _) => { if (_selected != null) _app.OpenUrl(_selected); });
        toolbar.Items.AddRange(new ToolStripItem[]
        {
            _startBtn, _stopBtn, _restartBtn, _openBtn,
            new ToolStripSeparator(),
            new ToolStripButton("Start all", null, (_, _) => _app.StartAll()),
            new ToolStripButton("Stop all", null, async (_, _) => await _app.StopAllAsync()),
            new ToolStripButton("Restart all", null, async (_, _) => await _app.RestartAllAsync()),
            new ToolStripSeparator(),
            new ToolStripButton("Open logs folder", null, (_, _) => _app.OpenLogsFolder()),
        });

        // --- Service list ---
        _list = new ListView
        {
            Dock = DockStyle.Fill,
            View = View.Details,
            FullRowSelect = true,
            MultiSelect = false,
            HideSelection = false,
            BorderStyle = BorderStyle.None,
            SmallImageList = new ImageList { ImageSize = new Size(16, 16), ColorDepth = ColorDepth.Depth32Bit },
        };
        _list.Columns.Add("Service", 190);
        _list.Columns.Add("Status", 140);
        _list.Columns.Add("Port", 60, HorizontalAlignment.Right);
        _list.Columns.Add("PID", 70, HorizontalAlignment.Right);
        _list.Columns.Add("Up for", 90, HorizontalAlignment.Right);
        _list.Columns.Add("Auto-restarts", 95, HorizontalAlignment.Right);
        _list.Columns.Add("Folder", 220);

        foreach (var service in _app.Services)
        {
            var item = new ListViewItem(service.Def.Name) { Tag = service, UseItemStyleForSubItems = false };
            for (var i = 1; i < _list.Columns.Count; i++) item.SubItems.Add("");
            _list.Items.Add(item);
        }
        _list.SelectedIndexChanged += (_, _) =>
        {
            if (_list.SelectedItems.Count == 1) Select((ManagedService)_list.SelectedItems[0].Tag!);
        };
        _list.DoubleClick += (_, _) => { if (_selected is { IsUp: true }) _app.OpenUrl(_selected); };

        // --- Log panel ---
        _logTitle = new Label { AutoSize = true, Font = new Font(Font, FontStyle.Bold), Padding = new Padding(0, 6, 0, 0) };
        _autoScroll = new CheckBox { Text = "Auto-scroll", Checked = true, AutoSize = true };
        var clearBtn = new Button { Text = "Clear view", AutoSize = true, FlatStyle = FlatStyle.System };
        clearBtn.Click += (_, _) => _log!.Clear();

        var logHeader = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(8, 4, 8, 4), WrapContents = false };
        logHeader.Controls.AddRange(new Control[] { _logTitle, new Label { Width = 24 }, _autoScroll, clearBtn });

        _log = new TextBox
        {
            Dock = DockStyle.Fill,
            Multiline = true,
            ReadOnly = true,
            WordWrap = false,
            ScrollBars = ScrollBars.Both,
            Font = new Font("Cascadia Mono", 9F),
            BackColor = Color.FromArgb(30, 30, 30),
            ForeColor = Color.FromArgb(220, 220, 220),
            BorderStyle = BorderStyle.None,
        };
        if (_log.Font.Name != "Cascadia Mono") _log.Font = new Font("Consolas", 9F);

        var logPanel = new Panel { Dock = DockStyle.Fill };
        logPanel.Controls.Add(_log);
        logPanel.Controls.Add(logHeader);

        var split = new SplitContainer
        {
            Dock = DockStyle.Fill,
            Orientation = Orientation.Horizontal,
            SplitterDistance = 210,
            FixedPanel = FixedPanel.Panel1,
        };
        split.Panel1.Controls.Add(_list);
        split.Panel2.Controls.Add(logPanel);

        Controls.Add(split);
        Controls.Add(toolbar);

        foreach (var service in _app.Services)
        {
            service.StateChanged += OnStateChanged;
            service.LogLineAdded += OnLogLine;
        }

        _refreshTimer = new System.Windows.Forms.Timer { Interval = 1000 };
        _refreshTimer.Tick += (_, _) => RefreshList();
        _refreshTimer.Start();

        RefreshList();
        if (_list.Items.Count > 0) _list.Items[0].Selected = true;
    }

    public void ShowAndActivate(ManagedService? select)
    {
        if (select != null)
        {
            foreach (ListViewItem item in _list.Items)
                item.Selected = ReferenceEquals(item.Tag, select);
        }
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    private void Select(ManagedService service)
    {
        _selected = service;
        _logTitle.Text = $"Log: {service.Def.Name}";
        _log.Lines = service.GetLogSnapshot();
        ScrollLogToEnd();
        UpdateButtons();
    }

    private void OnStateChanged(ManagedService service, ServiceState previous, ServiceState next)
    {
        RefreshList();
    }

    private void OnLogLine(ManagedService service, string line)
    {
        if (!ReferenceEquals(service, _selected) || IsDisposed) return;

        if (_log.TextLength > MaxLogTextLength)
            _log.Lines = service.GetLogSnapshot();
        else
            _log.AppendText(line + Environment.NewLine);

        if (_autoScroll.Checked) ScrollLogToEnd();
    }

    private void ScrollLogToEnd()
    {
        _log.SelectionStart = _log.TextLength;
        _log.ScrollToCaret();
    }

    private void RefreshList()
    {
        if (!Visible) return;

        foreach (ListViewItem item in _list.Items)
        {
            var s = (ManagedService)item.Tag!;
            var color = TrayIcons.ColorFor(s.State);
            var key = color.ToArgb().ToString();
            if (!_list.SmallImageList!.Images.ContainsKey(key)) _list.SmallImageList.Images.Add(key, TrayIcons.Dot(color));
            item.ImageKey = key;

            item.SubItems[1].Text = TrayIcons.Describe(s.State);
            item.SubItems[1].ForeColor = s.State is ServiceState.Crashed or ServiceState.NotResponding ? TrayIcons.Red : SystemColors.WindowText;
            item.SubItems[2].Text = s.Def.Port.ToString();
            item.SubItems[3].Text = s.Pid?.ToString() ?? "";
            item.SubItems[4].Text = s.UpSince is { } since ? FormatDuration(DateTime.Now - since) : "";
            item.SubItems[5].Text = s.AutoRestartCount > 0 ? s.AutoRestartCount.ToString() : "";
            item.SubItems[6].Text = s.Def.Dir;
        }
        UpdateButtons();
    }

    private void UpdateButtons()
    {
        var s = _selected;
        _startBtn.Enabled = s is { CanStart: true };
        _stopBtn.Enabled = s is { CanStop: true };
        _restartBtn.Enabled = s != null && s.State != ServiceState.Stopping;
        _restartBtn.Text = s?.State == ServiceState.External ? "Restart (take over)" : "Restart";
        _openBtn.Enabled = s is { IsUp: true };
    }

    private static string FormatDuration(TimeSpan t) =>
        t.TotalHours >= 1 ? $"{(int)t.TotalHours}h {t.Minutes:00}m" :
        t.TotalMinutes >= 1 ? $"{t.Minutes}m {t.Seconds:00}s" : $"{t.Seconds}s";

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Closing the window just hides it; Exit is in the tray menu
        if (e.CloseReason == CloseReason.UserClosing && !_app.IsExiting)
        {
            e.Cancel = true;
            Hide();
            return;
        }
        base.OnFormClosing(e);
    }

    protected override void OnVisibleChanged(EventArgs e)
    {
        base.OnVisibleChanged(e);
        if (Visible)
        {
            RefreshList();
            if (_selected != null) Select(_selected);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _refreshTimer.Dispose();
            foreach (var service in _app.Services)
            {
                service.StateChanged -= OnStateChanged;
                service.LogLineAdded -= OnLogLine;
            }
        }
        base.Dispose(disposing);
    }
}
