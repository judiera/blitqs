using BlitQSService;

// Windows service "BlitQSServer": runs node.exe with the BlitQS server and restarts it when it stops.
// Started from a console it runs in the foreground (Ctrl+C stops it), which is handy for testing:
//   BlitQSService.exe [--root <install folder>] [--data <data folder>]
var options = ServerOptions.FromArgs(args);

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(o => o.ServiceName = ServerOptions.ServiceName);
builder.Services.AddSingleton(options);
builder.Services.AddSingleton(new DailyLog(options.LogDir, "server"));
builder.Services.AddHostedService<NodeServerWorker>();
builder.Build().Run();
