using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Printing;
using System.Globalization;

// Shared with blitqs_windows (linked into BlitQSWindows.csproj): the same ticket on both.

public sealed record PrintTicketRequest
{
    public string TicketNumber { get; init; } = string.Empty;
    public string? Company { get; init; }
    public string? Location { get; init; }
    public string? ServiceTitle { get; init; }
    public string? Language { get; init; }
    public string? PaperWidth { get; init; }
    public string? PrinterName { get; init; }
    public string? TicketShowCompany { get; init; }
    public string? TicketShowSite { get; init; }
    public string? TicketShowDateTime { get; init; }
    public string? TicketShowTitle { get; init; }
    public string? TicketShowNumber { get; init; }
    public string? TicketShowService { get; init; }
    public string? TicketShowThanks { get; init; }
    public string? TicketThanksText { get; init; }
}

public sealed record PrintTicketResponse(
    string TicketNumber,
    string PrinterName,
    string PaperWidth,
    DateTimeOffset PrintedAt);

public static class TicketPrinter
{
    public static PrintTicketResponse Print(PrintTicketRequest request)
    {
        var paperWidth = string.Equals(request.PaperWidth, "58", StringComparison.OrdinalIgnoreCase) ? 58 : 88;
        var paperWidthHundredths = paperWidth == 58 ? 228 : 346;
        var paperHeightHundredths = EstimatePaperHeight(request, paperWidth);
        var printedAt = DateTimeOffset.Now;

        using var document = new PrintDocument();
        document.PrintController = new StandardPrintController();
        document.OriginAtMargins = false;
        document.DefaultPageSettings.Landscape = false;
        document.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);
        document.DefaultPageSettings.PaperSize = new PaperSize("ThermalTicket", paperWidthHundredths, paperHeightHundredths);

        if (!string.IsNullOrWhiteSpace(request.PrinterName))
        {
            document.PrinterSettings.PrinterName = request.PrinterName;
        }

        document.PrintPage += (_, e) =>
        {
            var graphics = e.Graphics ?? throw new InvalidOperationException("Print graphics context is unavailable.");
            DrawTicket(graphics, e.MarginBounds, request, paperWidth);
            e.HasMorePages = false;
        };

        document.Print();

        return new PrintTicketResponse(
            request.TicketNumber,
            string.IsNullOrWhiteSpace(request.PrinterName) ? document.PrinterSettings.PrinterName : request.PrinterName,
            paperWidth.ToString(CultureInfo.InvariantCulture),
            printedAt);
    }

    private static int EstimatePaperHeight(PrintTicketRequest request, int paperWidthMm)
    {
        var height = 180;

        if (IsEnabled(request.TicketShowCompany))
        {
            height += 24;
        }

        if (IsEnabled(request.TicketShowSite))
        {
            height += 20;
        }

        if (IsEnabled(request.TicketShowDateTime))
        {
            height += 20;
        }

        if (IsEnabled(request.TicketShowTitle))
        {
            height += 26;
        }

        if (IsEnabled(request.TicketShowNumber))
        {
            height += paperWidthMm == 58 ? 88 : 104;
        }

        if (IsEnabled(request.TicketShowService))
        {
            height += 28;
        }

        if (IsEnabled(request.TicketShowThanks))
        {
            height += 24;
        }

        return Math.Max(height, paperWidthMm == 58 ? 300 : 380);
    }

    private static void DrawTicket(Graphics graphics, Rectangle marginBounds, PrintTicketRequest request, int paperWidthMm)
    {
        graphics.SmoothingMode = SmoothingMode.AntiAlias;
        graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;

        using var borderPen = new Pen(Color.Black, 2);
        using var textBrush = new SolidBrush(Color.Black);
        using var centerFormat = new StringFormat
        {
            Alignment = StringAlignment.Center,
            LineAlignment = StringAlignment.Center
        };

        var outer = new RectangleF(6, 6, marginBounds.Width - 12, marginBounds.Height - 12);
        graphics.DrawRectangle(borderPen, outer.X, outer.Y, outer.Width, outer.Height);

        var innerPadding = paperWidthMm == 58 ? 10f : 14f;
        var contentWidth = outer.Width - innerPadding * 2;
        var y = outer.Y + innerPadding;
        var culture = string.Equals(request.Language, "fr", StringComparison.OrdinalIgnoreCase) ? "fr-FR" : "en-US";

        void DrawLine(string text, Font font, float lineHeight, float extraTop = 0, float extraBottom = 0)
        {
            if (string.IsNullOrWhiteSpace(text))
            {
                return;
            }

            y += extraTop;
            var rect = new RectangleF(outer.X + innerPadding, y, contentWidth, lineHeight);
            graphics.DrawString(text, font, textBrush, rect, centerFormat);
            y += lineHeight + extraBottom;
        }

        if (IsEnabled(request.TicketShowCompany) && !string.IsNullOrWhiteSpace(request.Company))
        {
            using var companyFont = new Font("Arial", paperWidthMm == 58 ? 10 : 12, FontStyle.Bold);
            DrawLine(request.Company.Trim().ToUpperInvariant(), companyFont, companyFont.GetHeight(graphics) + 2);
        }

        if (IsEnabled(request.TicketShowSite) && !string.IsNullOrWhiteSpace(request.Location))
        {
            using var siteFont = new Font("Arial", paperWidthMm == 58 ? 9 : 11, FontStyle.Regular);
            DrawLine(request.Location.Trim(), siteFont, siteFont.GetHeight(graphics) + 2);
        }

        if (IsEnabled(request.TicketShowDateTime))
        {
            using var dateFont = new Font("Arial", paperWidthMm == 58 ? 8 : 9, FontStyle.Regular);
            var stamp = DateTime.Now.ToString("d HH:mm", CultureInfo.GetCultureInfo(culture));
            DrawLine(stamp, dateFont, dateFont.GetHeight(graphics) + 2);
        }

        var topSectionUsed = IsEnabled(request.TicketShowCompany) || IsEnabled(request.TicketShowSite) || IsEnabled(request.TicketShowDateTime);
        var mainSectionUsed = IsEnabled(request.TicketShowTitle) || IsEnabled(request.TicketShowNumber) || IsEnabled(request.TicketShowService);

        if (topSectionUsed && mainSectionUsed)
        {
            y += 6;
            graphics.DrawLine(borderPen, outer.X + innerPadding, y, outer.Right - innerPadding, y);
            y += 12;
        }

        if (IsEnabled(request.TicketShowTitle))
        {
            using var titleFont = new Font("Arial", paperWidthMm == 58 ? 12 : 15, FontStyle.Bold);
            DrawLine(GetPrintTitle(request.Language), titleFont, titleFont.GetHeight(graphics) + 4);
        }

        if (IsEnabled(request.TicketShowNumber))
        {
            // Prefixed numbers ("VIP123") can be wider than the paper: shrink until they fit
            var numberText = request.TicketNumber.Trim();
            var numberSize = paperWidthMm == 58 ? 28f : 38f;
            while (numberSize > 14f)
            {
                using var probe = new Font("Arial", numberSize, FontStyle.Bold);
                if (graphics.MeasureString(numberText, probe).Width <= contentWidth) break;
                numberSize -= 2f;
            }
            using var numberFont = new Font("Arial", numberSize, FontStyle.Bold);
            DrawLine(numberText, numberFont, numberFont.GetHeight(graphics) + 6, 2, 2);
        }

        if (IsEnabled(request.TicketShowService) && !string.IsNullOrWhiteSpace(request.ServiceTitle))
        {
            using var serviceFont = new Font("Arial", paperWidthMm == 58 ? 11 : 13, FontStyle.Bold);
            DrawLine(request.ServiceTitle.Trim(), serviceFont, serviceFont.GetHeight(graphics) + 4);
        }

        if (IsEnabled(request.TicketShowThanks))
        {
            using var thanksFont = new Font("Arial", paperWidthMm == 58 ? 9 : 10, FontStyle.Regular);
            var thanksText = string.IsNullOrWhiteSpace(request.TicketThanksText)
                ? GetPrintThanks(request.Language)
                : request.TicketThanksText.Trim();
            DrawLine(thanksText, thanksFont, thanksFont.GetHeight(graphics) + 2);
        }
    }

    private static bool IsEnabled(string? value)
    {
        return !string.Equals(value, "false", StringComparison.OrdinalIgnoreCase) &&
               !string.Equals(value, "no", StringComparison.OrdinalIgnoreCase);
    }

    private static string GetPrintTitle(string? language)
    {
        return string.Equals(language, "fr", StringComparison.OrdinalIgnoreCase) ? "Votre ticket" : "Your ticket";
    }

    private static string GetPrintThanks(string? language)
    {
        return string.Equals(language, "fr", StringComparison.OrdinalIgnoreCase) ? "Merci de patienter" : "Thank you for waiting";
    }
}