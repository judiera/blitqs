// Name, version and build number of this program, compiled in by Directory.Build.props
// (InformationalVersion "2.0.0+build.28.abc1234"). Linked into every .NET program of BlitQS.
using System.Reflection;

internal static class BlitQSBuild
{
    public const string Name = "BlitQS";

    private static readonly string Informational =
        typeof(BlitQSBuild).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "";

    /// <summary>"2.0.0"</summary>
    public static string Version => Informational.Split('+')[0];

    /// <summary>"28" ("0" when built without git)</summary>
    public static string Build => Part(1) ?? "0";

    /// <summary>Short commit id, or "".</summary>
    public static string Commit => Part(2) ?? "";

    /// <summary>"BlitQS 2.0.0 · build 28"</summary>
    public static string Label => $"{Name} {Version} · build {Build}";

    /// <summary>"BlitQS 2.0.0 · build 28 (abc1234)"</summary>
    public static string Full => Commit.Length > 0 ? $"{Label} ({Commit})" : Label;

    private static string? Part(int index)
    {
        var plus = Informational.IndexOf('+');
        if (plus < 0) return null;
        var parts = Informational[(plus + 1)..].Split('.');
        // parts: "build", "<n>", "<commit>"
        return index < parts.Length && parts[0] == "build" ? parts[index] : null;
    }
}
