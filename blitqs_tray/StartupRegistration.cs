using Microsoft.Win32;

namespace BlitQSTray;

/// <summary>"Launch at Windows login" via the current user's Run key (no admin rights needed).</summary>
internal static class StartupRegistration
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string ValueName = "BlitQS Tray";
    private const string OldValueName = "QMS Tray";   // before the rename to BlitQS

    private static string ExePath => Environment.ProcessPath ?? Application.ExecutablePath;

    /// <summary>Replaces a "QMS Tray" entry (pointing to the old QmsTray.exe) with this exe.</summary>
    public static void MigrateOldEntry()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, writable: true);
            if (key?.GetValue(OldValueName) == null) return;
            key.DeleteValue(OldValueName, throwOnMissingValue: false);
            key.SetValue(ValueName, $"\"{ExePath}\"");
        }
        catch
        {
            // Not fatal: the user can enable "Launch at login" again from the menu.
        }
    }

    public static bool IsEnabled()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath);
        return key?.GetValue(ValueName) is string value &&
               value.Contains(ExePath, StringComparison.OrdinalIgnoreCase);
    }

    public static void SetEnabled(bool enabled)
    {
        using var key = Registry.CurrentUser.CreateSubKey(RunKeyPath);
        if (enabled)
            key.SetValue(ValueName, $"\"{ExePath}\"");
        else
            key.DeleteValue(ValueName, throwOnMissingValue: false);
    }
}
