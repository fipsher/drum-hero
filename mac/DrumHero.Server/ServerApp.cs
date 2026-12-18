using System.Text.Json;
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

    /// Outside the app bundle, so reinstalling never wipes songs or settings. Dev runs pass DataDir=<repo>/data.
    public static readonly string DefaultDataDir =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Library", "Application Support", "DrumHero");

    public static WebApplication Build(string[] args)
    {
        // Web build next to the binary (copied there by DrumHero.Mac.csproj), not in the project folder `dotnet run` starts in.
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = args,
            WebRootPath = Path.Combine(AppContext.BaseDirectory, "wwwroot"),
        });
        builder.AddServiceDefaults();
        if (string.IsNullOrEmpty(builder.Configuration["urls"]))
            builder.WebHost.UseUrls(DefaultUrl);
        builder.Services.AddSingleton<HitHub>();
        builder.Services.AddSingleton(new Store(builder.Configuration["DataDir"] ?? DefaultDataDir));

        var app = builder.Build();
        app.MapDefaultEndpoints();
        app.UseWebSockets();
        app.UseDefaultFiles();
        app.UseStaticFiles(); // the web build (web/dist), so the phone opens http://<mac>.local:5180 with no dev tools

        app.Map("/ws", async (HttpContext ctx, HitHub hub) =>
        {
            if (!ctx.WebSockets.IsWebSocketRequest)
                return Results.BadRequest();
            using var socket = await ctx.WebSockets.AcceptWebSocketAsync();
            await hub.HandleAsync(socket, ctx.RequestAborted);
            return Results.Empty;
        });

        // Storage API: off the hit path, plain files. No game logic.
        app.MapGet("/api/docs/{name}", (string name, Store store) =>
            !Store.IsValidName(name) ? Results.BadRequest()
            : store.Read(name) is { } json ? Results.Text(json, "application/json")
            : Results.NotFound());

        app.MapPut("/api/docs/{name}", async (string name, HttpRequest request, Store store) =>
        {
            if (!Store.IsValidName(name)) return Results.BadRequest();
            if (request.ContentLength > Store.MaxBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            using var reader = new StreamReader(request.Body);
            var json = await reader.ReadToEndAsync(request.HttpContext.RequestAborted);
            if (json.Length > Store.MaxBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            try
            {
                store.Write(name, json);
            }
            catch (JsonException)
            {
                return Results.BadRequest("Body is not valid JSON");
            }
            return Results.NoContent();
        });

        app.MapGet("/api/songs", (Store store) => Results.Text($"[{string.Join(",", store.Songs())}]", "application/json"));
        app.MapPut("/api/songs/{id}", async (string id, HttpRequest request, Store store) =>
        {
            if (!Store.IsValidSongId(id)) return Results.BadRequest();
            if (request.ContentLength > Store.MaxSongBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            using var reader = new StreamReader(request.Body);
            var json = await reader.ReadToEndAsync(request.HttpContext.RequestAborted);
            if (json.Length > Store.MaxSongBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            try
            {
                store.WriteSong(id, json); // the UI checked the chart's shape; the backend keeps no game logic
            }
            catch (JsonException)
            {
                return Results.BadRequest("Body is not valid JSON");
            }
            return Results.NoContent();
        });
        app.MapGet("/api/songs/audio/{file}", (string file, Store store) =>
            store.AudioPath(file) is { } path
                ? Results.File(path, Store.AudioTypes[Path.GetExtension(path).ToLowerInvariant()], enableRangeProcessing: true)
                : Results.NotFound());
        app.MapGet("/api/sheets/{id}/{file}", (string id, string file, Store store) =>
            store.SheetPath(id, file) is { } path
                ? Results.File(path, Store.SheetTypes[Path.GetExtension(path).ToLowerInvariant()])
                : Results.NotFound());
        app.MapPut("/api/sheets/{id}/{file}", async (string id, string file, HttpRequest request, Store store) =>
        {
            if (!Store.IsValidSongId(id) || !Store.IsSheetImage(file)) return Results.BadRequest();
            if (request.ContentLength > Store.MaxSheetBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            using var body = new MemoryStream();
            await request.Body.CopyToAsync(body, request.HttpContext.RequestAborted);
            if (body.Length > Store.MaxSheetBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            store.WriteSheetImage(id, file, body.ToArray());
            return Results.NoContent();
        });

        return app;
    }
}
