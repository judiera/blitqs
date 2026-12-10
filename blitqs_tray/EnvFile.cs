using System.Text;

namespace BlitQSTray;

/// <summary>A dotenv file (server.env, ticketing-system\.env) edited in place: other lines and comments are kept.</summary>
public sealed class EnvFile
{
    private readonly string _path;
    private readonly List<string> _lines;

    private EnvFile(string path, List<string> lines)
    {
        _path = path;
        _lines = lines;
    }

    public static EnvFile Load(string path) => new(path, File.ReadAllLines(path).ToList());

    public string? Get(string key)
    {
        var line = _lines.LastOrDefault(l => l.TrimStart().StartsWith(key + "=", StringComparison.Ordinal));
        if (line == null) return null;
        var value = line[(line.IndexOf('=') + 1)..].Trim();
        if (value.Length >= 2 && (value[0] == '\'' || value[0] == '"') && value[^1] == value[0]) return value[1..^1];
        var comment = value.IndexOf(" #", StringComparison.Ordinal);
        return comment >= 0 ? value[..comment].TrimEnd() : value;
    }

    /// <summary>Replaces the key's line, or an example line "# KEY=...", or appends one.</summary>
    public void Set(string key, string value)
    {
        var line = $"{key}={Quote(value)}";
        var i = _lines.FindLastIndex(l => l.TrimStart().StartsWith(key + "=", StringComparison.Ordinal));
        if (i < 0) i = _lines.FindIndex(l => l.TrimStart().TrimStart('#').TrimStart().StartsWith(key + "=", StringComparison.Ordinal));
        if (i >= 0) _lines[i] = line; else _lines.Add(line);
    }

    public void Remove(string key) =>
        _lines.RemoveAll(l => l.TrimStart().StartsWith(key + "=", StringComparison.Ordinal));

    /// <summary>Overwrites the file in place, so its permissions stay as they are.</summary>
    public void Save() => File.WriteAllLines(_path, _lines, new UTF8Encoding(false));

    /// <summary>Plain when safe; single quotes (taken literally by dotenv) for spaces, # and double quotes.</summary>
    private static string Quote(string value)
    {
        if (value.IndexOfAny(new[] { '\r', '\n' }) >= 0) throw new ArgumentException("Values cannot span several lines.");
        if (value.Length == 0 || !value.Any(c => char.IsWhiteSpace(c) || c is '#' or '\'' or '"' or '`' or '\\')) return value;
        if (!value.Contains('\'')) return $"'{value}'";
        if (!value.Contains('"') && !value.Contains('\\')) return $"\"{value}\"";
        throw new ArgumentException("A value cannot contain both ' and \" (or ' and \\).");
    }
}
