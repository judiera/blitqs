using System.Text;

namespace BlitQSService;

/// <summary>Thread-safe log file per day: &lt;dir&gt;\&lt;name&gt;_yyyy-MM-dd.log, lines prefixed with the time.
/// Same format as BlitQS Tray logs, so the tray can show them. Files older than 30 days are deleted.</summary>
public sealed class DailyLog : IDisposable
{
    private const int KeepDays = 30;
    private readonly string _dir;
    private readonly string _name;
    private readonly object _lock = new();
    private StreamWriter? _writer;
    private DateTime _day;

    public DailyLog(string dir, string name)
    {
        _dir = dir;
        _name = name;
    }

    public string PathFor(DateTime day) => Path.Combine(_dir, $"{_name}_{day:yyyy-MM-dd}.log");

    public void Write(string text)
    {
        var now = DateTime.Now;
        lock (_lock)
        {
            try
            {
                if (_writer == null || now.Date != _day) Roll(now.Date);
                _writer!.WriteLine($"{now:HH:mm:ss}  {text}");
            }
            catch
            {
                // Logging is best effort: never stop the server over a disk problem
            }
        }
    }

    private void Roll(DateTime day)
    {
        _writer?.Dispose();
        Directory.CreateDirectory(_dir);
        var stream = new FileStream(PathFor(day), FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete);
        _writer = new StreamWriter(stream, new UTF8Encoding(false)) { AutoFlush = true };
        _day = day;

        foreach (var file in Directory.EnumerateFiles(_dir, $"{_name}_*.log"))
        {
            try
            {
                if (File.GetLastWriteTime(file) < day.AddDays(-KeepDays)) File.Delete(file);
            }
            catch
            {
                // in use or no rights: try again tomorrow
            }
        }
    }

    public void Dispose()
    {
        lock (_lock)
        {
            _writer?.Dispose();
            _writer = null;
        }
    }
}
