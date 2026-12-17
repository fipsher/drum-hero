using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace DrumHero.Server;

public static class ServerApp
{
    /// Listens on the LAN so the phone can reach it. Aspire / --urls override this.
    public const string DefaultUrl = "http://0.0.0.0:5180";

    public static WebApplication Build(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);
        builder.AddServiceDefaults();
        if (string.IsNullOrEmpty(builder.Configuration["urls"]))
            builder.WebHost.UseUrls(DefaultUrl);
        builder.Services.AddSingleton<HitHub>();

        var app = builder.Build();
        app.MapDefaultEndpoints();
        app.UseWebSockets();
        app.UseDefaultFiles();
        app.UseStaticFiles(); // production web build lives in wwwroot

        app.Map("/ws", async (HttpContext ctx, HitHub hub) =>
        {
            if (!ctx.WebSockets.IsWebSocketRequest)
                return Results.BadRequest();
            using var socket = await ctx.WebSockets.AcceptWebSocketAsync();
            await hub.HandleAsync(socket, ctx.RequestAborted);
            return Results.Empty;
        });

        return app;
    }
}
