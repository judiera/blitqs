namespace BlitQSTray;

/// <summary>"Database connection" window: edit, test and save the server's database settings, then restart it.</summary>
internal sealed class DatabaseForm : Form
{
    private readonly DatabaseTarget _target;
    private readonly TextBox _host = new();
    private readonly NumericUpDown _port = new() { Minimum = 1, Maximum = 65535 };
    private readonly TextBox _database = new();
    private readonly TextBox _user = new();
    private readonly TextBox _password = new() { UseSystemPasswordChar = true };
    private readonly CheckBox _showPassword = new() { Text = "Show", AutoSize = true };
    private readonly CheckBox _ssl = new() { Text = "Encrypt the connection (TLS), needed for a remote MySQL 8 server", AutoSize = true };
    private readonly CheckBox _sslVerify = new() { Text = "Verify the server certificate (untick for a self-signed certificate)", AutoSize = true };
    private readonly Label _status = new() { AutoSize = true };
    private readonly Button _test = new() { Text = "Test connection", AutoSize = true };
    private readonly Button _save = new() { Text = "Save and restart the server", AutoSize = true };
    private readonly Button _cancel = new() { Text = "Close", AutoSize = true, DialogResult = DialogResult.Cancel };

    public DatabaseForm(DatabaseTarget target)
    {
        _target = target;
        Text = $"BlitQS: database connection · build {BlitQSBuild.Build}";
        Font = SystemFonts.MessageBoxFont ?? Font;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        // Sized from its content; sizes below are at 96 DPI and scaled to the screen (125 %, 150 %...)
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        int Px(int value) => LogicalToDeviceUnits(value);
        foreach (var box in new Control[] { _host, _database, _user, _password }) box.Width = Px(300);
        _port.Width = Px(90);
        _status.MaximumSize = new Size(Px(520), 0);
        _status.Margin = new Padding(0, Px(8), 0, 0);
        CancelButton = _cancel;
        try { Icon = TrayIcons.AppIcon(TrayIcons.Green); } catch { /* default icon */ }

        var grid = new TableLayoutPanel { ColumnCount = 2, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Margin = Padding.Empty };
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        void Row(string label, Control control)
        {
            grid.Controls.Add(new Label { Text = label, AutoSize = true, Anchor = AnchorStyles.Left, Margin = new Padding(0, Px(4), Px(10), Px(4)) });
            grid.Controls.Add(control);
        }
        var passwordRow = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false, Margin = Padding.Empty };
        passwordRow.Controls.Add(_password);
        passwordRow.Controls.Add(_showPassword);

        var header = new Label { Text = $"{target.Description}\n{target.EnvPath}", AutoSize = true, ForeColor = SystemColors.GrayText, Margin = new Padding(0, 0, 0, Px(10)) };
        grid.Controls.Add(header);
        grid.SetColumnSpan(header, 2);
        Row("Server:", _host);
        Row("Port:", _port);
        Row("Database:", _database);
        Row("User:", _user);
        Row("Password:", passwordRow);
        grid.Controls.Add(_ssl);
        grid.SetColumnSpan(_ssl, 2);
        grid.Controls.Add(_sslVerify);
        grid.SetColumnSpan(_sslVerify, 2);
        _ssl.Margin = new Padding(0, Px(8), 0, 0);
        _sslVerify.Margin = new Padding(Px(20), 0, 0, 0);
        grid.Controls.Add(_status);
        grid.SetColumnSpan(_status, 2);

        var buttons = new FlowLayoutPanel
        {
            AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false, FlowDirection = FlowDirection.RightToLeft,
            Anchor = AnchorStyles.Right, Margin = new Padding(0, Px(12), 0, 0),
        };
        buttons.Controls.AddRange(new Control[] { _cancel, _save, _test });
        foreach (Control b in buttons.Controls) b.Padding = new Padding(Px(8), Px(2), Px(8), Px(2));

        // One container, not docked: an auto-sized form grows to fit it
        var root = new TableLayoutPanel
        {
            ColumnCount = 1, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
            Location = Point.Empty, Padding = new Padding(Px(14)),
        };
        root.Controls.Add(grid);
        root.Controls.Add(buttons);
        Controls.Add(root);

        _showPassword.CheckedChanged += (_, _) => _password.UseSystemPasswordChar = !_showPassword.Checked;
        _ssl.CheckedChanged += (_, _) => _sslVerify.Enabled = _ssl.Checked;
        _test.Click += async (_, _) => await TestAsync();
        _save.Click += async (_, _) => await SaveAsync();

        Load += (_, _) => LoadSettings();
    }

    private void LoadSettings()
    {
        try
        {
            var s = _target.Load();
            _host.Text = s.Host;
            _port.Value = Math.Clamp(s.Port, 1, 65535);
            _database.Text = s.Database;
            _user.Text = s.User;
            _password.Text = s.Password;
            _ssl.Checked = s.Ssl;
            _sslVerify.Checked = s.SslVerify;
            _sslVerify.Enabled = s.Ssl;
        }
        catch (Exception ex)
        {
            SetStatus(false, $"Could not read {_target.EnvPath}: {ex.Message}");
            _test.Enabled = _save.Enabled = false;
        }
    }

    private DatabaseSettings? Current()
    {
        if (string.IsNullOrWhiteSpace(_host.Text) || string.IsNullOrWhiteSpace(_database.Text) || string.IsNullOrWhiteSpace(_user.Text))
        {
            SetStatus(false, "Enter the server, the database and the user.");
            return null;
        }
        return new DatabaseSettings(_host.Text.Trim(), (int)_port.Value, _database.Text.Trim(), _user.Text.Trim(),
            _password.Text, _ssl.Checked, _sslVerify.Checked);
    }

    private async Task<bool> TestAsync()
    {
        var s = Current();
        if (s == null) return false;
        Busy(true, "Testing the connection…");
        var (ok, message) = await _target.TestAsync(s);
        Busy(false);
        SetStatus(ok, message);
        return ok;
    }

    private async Task SaveAsync()
    {
        var s = Current();
        if (s == null) return;
        if (!await TestAsync())
        {
            var answer = MessageBox.Show(this, "The connection test failed. Save these settings anyway?\n\nBlitQS Server will not work until the database answers.",
                Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
            if (answer != DialogResult.Yes) return;
        }
        try
        {
            _target.Save(s);
        }
        catch (Exception ex)
        {
            SetStatus(false, $"Could not save {_target.EnvPath}: {ex.Message}");
            return;
        }
        Busy(true, "Saved. Restarting the server…");
        var error = await _target.RestartServerAsync();
        Busy(false);
        SetStatus(error == null, error == null
            ? "Saved, and the server restarted with the new settings."
            : $"Saved, but the server did not restart: {error}");
    }

    private void Busy(bool busy, string? text = null)
    {
        UseWaitCursor = busy;
        _test.Enabled = _save.Enabled = !busy;
        if (text != null) { _status.ForeColor = SystemColors.ControlText; _status.Text = text; }
    }

    private void SetStatus(bool ok, string text)
    {
        _status.ForeColor = ok ? Color.FromArgb(0, 120, 60) : Color.FromArgb(190, 30, 30);
        _status.Text = text;
    }
}
