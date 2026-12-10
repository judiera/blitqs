using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;

namespace BlitQSTray;

/// <summary>Status colors and generated icons (no image assets needed).</summary>
internal static class TrayIcons
{
    public static readonly Color Green = Color.FromArgb(16, 124, 16);
    public static readonly Color Blue = Color.FromArgb(15, 108, 189);
    public static readonly Color Amber = Color.FromArgb(202, 80, 16);
    public static readonly Color Red = Color.FromArgb(196, 43, 28);
    public static readonly Color Gray = Color.FromArgb(110, 110, 110);

    private static readonly Dictionary<Color, Icon> IconCache = new();
    private static readonly Dictionary<Color, Bitmap> DotCache = new();

    public static Color ColorFor(ServiceState state) => state switch
    {
        ServiceState.Running => Green,
        ServiceState.External => Green,
        ServiceState.Starting or ServiceState.Stopping => Blue,
        ServiceState.NotResponding => Amber,
        ServiceState.Crashed => Red,
        _ => Gray,
    };

    public static string Describe(ServiceState state) => state switch
    {
        ServiceState.Running => "Running",
        ServiceState.External => "Running (external)",
        ServiceState.Starting => "Starting…",
        ServiceState.Stopping => "Stopping…",
        ServiceState.NotResponding => "Not responding",
        ServiceState.Crashed => "Crashed",
        _ => "Stopped",
    };

    /// <summary>Round "Q" badge in the given color, for the notification area.</summary>
    public static Icon AppIcon(Color color)
    {
        if (IconCache.TryGetValue(color, out var cached)) return cached;

        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            g.Clear(Color.Transparent);
            using var fill = new SolidBrush(color);
            g.FillEllipse(fill, 1, 1, 30, 30);
            using var font = new Font("Segoe UI", 17, FontStyle.Bold, GraphicsUnit.Pixel);
            using var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
            g.DrawString("Q", font, Brushes.White, new RectangleF(0, -1, 32, 32), format);
        }

        var handle = bmp.GetHicon();
        var icon = (Icon)Icon.FromHandle(handle).Clone();
        DestroyIcon(handle);
        IconCache[color] = icon;
        return icon;
    }

    /// <summary>Small status dot for menus and lists.</summary>
    public static Bitmap Dot(Color color)
    {
        if (DotCache.TryGetValue(color, out var cached)) return cached;
        var bmp = new Bitmap(16, 16);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);
            using var fill = new SolidBrush(color);
            g.FillEllipse(fill, 4, 4, 8, 8);
        }
        DotCache[color] = bmp;
        return bmp;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool DestroyIcon(IntPtr hIcon);
}
