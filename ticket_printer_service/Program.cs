
var builder = WebApplication.CreateBuilder(args);

// Port 3101 on this PC, unless ASPNETCORE_URLS / --urls says otherwise
// (launchSettings.json only applies to "dotnet run", not to the published exe).
if (string.IsNullOrEmpty(builder.Configuration["urls"]))
{
    builder.WebHost.UseUrls("http://localhost:3101");
}

builder.Services.AddOpenApi();
builder.Services.AddCors(options =>
{
    options.AddPolicy("TouchscreenCors", policy =>
    {
        policy
            .WithOrigins(
                "http://localhost:3000",
                "http://localhost:3001",
                "http://localhost:3003",
                "http://localhost:5173")
            .AllowAnyHeader()
            .AllowAnyMethod();
    });
});

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseCors("TouchscreenCors");

app.MapGet("/health", () => Results.Ok(new
{
    service = "ticket_printer_service",
    name = BlitQSBuild.Name,
    version = BlitQSBuild.Version,
    build = BlitQSBuild.Build,
    commit = BlitQSBuild.Commit,
    status = "ok",
    timestamp = DateTimeOffset.UtcNow
}));

app.MapPost("/print/ticket", (PrintTicketRequest request) =>
{
    if (string.IsNullOrWhiteSpace(request.TicketNumber))
    {
        return Results.BadRequest(new { error = "ticketNumber is required" });
    }

    var result = TicketPrinter.Print(request);
    return Results.Ok(result);
});

app.Run();
