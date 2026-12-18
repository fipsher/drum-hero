// Dev-only orchestration: one run starts the Mac app (hosting the backend) and the Vite dev server.
var builder = DistributedApplication.CreateBuilder(args);

var mac = builder.AddProject<Projects.DrumHero_Mac>("mac")
    .WithHttpEndpoint()
    // Dev storage in the repo (git-ignored); the installed app uses ~/Library/Application Support/DrumHero.
    .WithEnvironment("DataDir", Path.GetFullPath(Path.Combine(builder.AppHostDirectory, "../../data")))
    // No web/dist in dev: the window and the phone link use the Vite server below.
    .WithEnvironment("GamePort", "5173");

builder.AddViteApp("web", "../../web")
    // Not proxied, so Vite itself listens on the LAN at a fixed port the phone can bookmark.
    .WithEndpoint("http", e => { e.Port = 5173; e.IsProxied = false; })
    .WithEnvironment("MAC_HTTP", mac.GetEndpoint("http"))
    .WaitFor(mac);

builder.Build().Run();
