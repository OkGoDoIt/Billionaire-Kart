using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using BillionaireKart.Server.Pads;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>Phones as controllers (docs/native/phone-controller.md): one screen, its phones, and everything that can
/// come between them.</summary>
[Collection("app")]
public sealed class PadTests(TestApp app)
{
    /// <summary>One end of a pairing: a screen or a phone, over a real WebSocket.</summary>
    sealed class End : IAsyncDisposable
    {
        public WebSocket Ws { get; private init; } = null!;
        readonly Channel<(JsonElement? Text, byte[]? Frame)> _inbox = Channel.CreateUnbounded<(JsonElement?, byte[]?)>();

        public static async Task<End> Open(WebApplicationFactory<Program> server, object hello, string origin = TestApp.Origin)
        {
            var client = server.Server.CreateWebSocketClient();
            client.ConfigureRequest = r => r.Headers["Origin"] = origin;
            var e = new End { Ws = await client.ConnectAsync(new Uri(server.Server.BaseAddress, "/ws/pad"), default) };
            _ = Task.Run(e.Receive);
            await e.Send(hello);
            return e;
        }

        async Task Receive()
        {
            var buf = new byte[8192];
            try
            {
                while (true)
                {
                    var r = await Ws.ReceiveAsync(buf, default);
                    if (r.MessageType == WebSocketMessageType.Close) break;
                    if (r.MessageType == WebSocketMessageType.Binary) _inbox.Writer.TryWrite((null, buf[..r.Count]));
                    else _inbox.Writer.TryWrite((JsonDocument.Parse(buf.AsMemory(0, r.Count)).RootElement.Clone(), null));
                }
            }
            catch { }
            _inbox.Writer.TryComplete();
        }

        public Task Send(object m) => Ws.SendAsync(JsonSerializer.SerializeToUtf8Bytes(m), WebSocketMessageType.Text, true, default);
        public Task Drive(byte seat, byte mark) { var f = new byte[PadRelay.FrameBytes]; (f[0], f[1], f[6]) = (1, seat, mark); return Ws.SendAsync(f, WebSocketMessageType.Binary, true, default); }

        async Task<(JsonElement? Text, byte[]? Frame)> Any()
        {
            using var cts = new CancellationTokenSource(5000);
            return await _inbox.Reader.ReadAsync(cts.Token);
        }
        public async Task<JsonElement> Next(string t) { while (true) if ((await Any()).Text is { } m && m.Str("t") == t) return m; }
        public async Task<byte[]> NextFrame() { while (true) if ((await Any()).Frame is { } f) return f; }
        public async Task Refused(string code) => Assert.Equal(code, (await Next("err")).Str("code"));
        /// <summary>The other side has closed this socket.</summary>
        public async Task Closed() { using var cts = new CancellationTokenSource(5000); while (await _inbox.Reader.WaitToReadAsync(cts.Token)) while (_inbox.Reader.TryRead(out _)) { } }
        public void Drop() => Ws.Abort();
        public ValueTask DisposeAsync() { try { Ws.Abort(); } catch { } return ValueTask.CompletedTask; }
    }

    Task<End> Screen(WebApplicationFactory<Program> s, string? key = null, int[]? seats = null) => End.Open(s, new { t = "screen", key, seats });
    Task<End> Phone(WebApplicationFactory<Program> s, string? code, string? key = null) => End.Open(s, new { t = "phone", code, key });

    [Fact]
    public async Task A_single_controller_has_one_place_and_a_room_code_cannot_take_it()
    {
        await using var host = await app.NewGamer();
        await host.Send(new { t = "create" });
        var room = (await host.Room(_ => true)).Str("code");
        await using var screen = await End.Open(app.Factory, new { t = "screen", limit = 1 });
        var code = (await screen.Next("code")).Str("code");
        Assert.NotEqual(room, code);
        await using (var wrong = await Phone(app.Factory, room)) await wrong.Refused("room_code");
        await using var first = await Phone(app.Factory, code);
        var seat = await first.Next("seat");
        await using (var extra = await Phone(app.Factory, code)) await extra.Refused("full");
        await using var back = await Phone(app.Factory, code, seat.Str("key"));
        Assert.Equal(seat.Int("seat"), (await back.Next("seat")).Int("seat"));
        await screen.Send(new { t = "end" });
    }

    [Fact]
    public async Task Phones_pair_with_a_screen_come_back_to_their_places_and_outlive_a_restart()
    {
        await app.UseSettings(new() { ["WrongCodesPerAddress"] = "3", ["SeatHoldSeconds"] = "30", ["RoomIdleMinutes"] = "5" });
        // keys on disk, as in production, so they outlive the server
        var keys = Directory.CreateTempSubdirectory("bk-pad-keys-");
        WebApplicationFactory<Program> Start()
        {
            Environment.SetEnvironmentVariable("Kart__KeyDirectory", keys.FullName);
            try { var s = new WebApplicationFactory<Program>(); _ = s.Server; return s; }
            finally { Environment.SetEnvironmentVariable("Kart__KeyDirectory", null); }
        }
        var server = Start();
        await Assert.ThrowsAnyAsync<Exception>(() => End.Open(server, new { t = "screen" }, "https://elsewhere.example"));
        await using (await End.Open(server, new { t = "screen" }, "bkapp://game")) { }
        await using (await End.Open(server, new { t = "screen" }, "https://appassets.androidplatform.net")) { }

        // Four phones at the same moment get four places, whatever the case of the code; a fifth is told it is full.
        var screen = await Screen(server);
        var hello = await screen.Next("code");
        var (code, screenKey) = (hello.Str("code")!, hello.Str("key")!);
        var phones = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Phone(server, code.ToLowerInvariant())));
        var seats = await Task.WhenAll(phones.Select(p => p.Next("seat")));
        Assert.Equal([0, 1, 2, 3], seats.Select(s => s.Int("seat")).Order());
        for (int i = 0; i < 4; i++) await screen.Next("phone");
        await using (var fifth = await Phone(server, code)) await fifth.Refused("full");

        // Driving goes to the screen under the sender's own seat, whatever the frame claims. What the screen says goes to one phone.
        var one = phones[Array.FindIndex(seats, s => s.Int("seat") == 1)];
        var keyOne = seats.First(s => s.Int("seat") == 1).Str("key")!;
        await one.Drive(3, 77);
        var frame = await screen.NextFrame();
        Assert.Equal((1, 77), (frame[1], frame[6]));
        await screen.Send(new { t = "to", seat = 1, m = new { p = 2 } });
        Assert.Equal(2, (await one.Next("game")).GetProperty("m").Int("p"));
        await one.Send(new { t = "say", m = new { racer = "elon" } });
        var said = await screen.Next("say");
        Assert.Equal((1, "elon"), (said.Int("seat"), said.GetProperty("m").Str("racer")));

        // A phone that drops: the screen hears, the place is kept, and the key (not the code) gives it back.
        one.Drop();
        var gone = await screen.Next("phone");
        Assert.True(gone.Int("seat") == 1 && !gone.GetProperty("on").GetBoolean() && !gone.TryGetProperty("left", out _));
        await using (var stranger = await Phone(server, code)) await stranger.Refused("full");
        one = await Phone(server, null, keyOne);
        Assert.Equal(1, (await one.Next("seat")).Int("seat"));

        // One that leaves gives the place up, and its old key then opens nothing.
        await one.Send(new { t = "leave" });
        while (!(await screen.Next("phone")).TryGetProperty("left", out _)) { }
        one = await Phone(server, code);
        Assert.Equal(1, (await one.Next("seat")).Int("seat"));
        await using (var late = await Phone(server, null, keyOne)) await late.Refused("gone");

        // The screen reloads: the phones hear, and the same code and places are there when it is back.
        screen.Drop();
        Assert.False((await one.Next("screen")).GetProperty("on").GetBoolean());
        screen = await Screen(server, screenKey);
        hello = await screen.Next("code");
        Assert.Equal(code, hello.Str("code"));
        Assert.Equal(4, hello.Arr("seats").Count(s => s.GetProperty("on").GetBoolean()));
        Assert.True((await one.Next("screen")).GetProperty("on").GetBoolean());

        // Closed to new phones, then wrong codes: after three, even the right one is refused for a while. A key still works.
        await screen.Send(new { t = "open", on = false });
        await screen.Send(new { t = "drop", seat = 1 });
        await one.Refused("dropped");
        await using (var p = await Phone(server, code)) await p.Refused("closed");
        await screen.Send(new { t = "open", on = true });
        for (int i = 0; i < 3; i++) await using (var p = await Phone(server, code == "BBBB" ? "CCCC" : "BBBB")) await p.Refused("no_code");
        await using (var p = await Phone(server, code)) await p.Refused("tries");
        var (two, keyTwo) = (phones[Array.FindIndex(seats, s => s.Int("seat") == 2)], seats.First(s => s.Int("seat") == 2).Str("key")!);

        // A restart: every socket is closed at once, and on a new server the keys make the same pairing again. A phone
        // that is back before its screen is told to wait; the screen names the places that were taken, and they are kept.
        await server.DisposeAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(10));
        await two.Closed();
        server = Start();
        await using (var early = await Phone(server, null, keyTwo)) await early.Refused("gone");
        screen = await Screen(server, screenKey, [0, 2, 3]);
        Assert.Equal(code, (await screen.Next("code")).Str("code"));
        await using var newcomer = await Phone(server, code);
        Assert.Equal(1, (await newcomer.Next("seat")).Int("seat"));
        two = await Phone(server, null, keyTwo);
        Assert.Equal(2, (await two.Next("seat")).Int("seat"));

        // Time runs out: a place nobody came back to, then a screen that never did. The code is then a wrong one.
        await app.UseSettings(new() { ["SeatHoldSeconds"] = "0", ["RoomIdleMinutes"] = "0" });
        await server.Services.GetRequiredService<BillionaireKart.Server.Settings.SettingsService>().LoadAsync();
        while (!(await screen.Next("phone")).TryGetProperty("left", out _)) { }
        screen.Drop();
        await two.Refused("ended");
        await using (var p = await Phone(server, code)) await p.Refused("no_code");
        Assert.Equal(0, server.Services.GetRequiredService<PadRelay>().Count);

        // Too big a message ends a connection, and so does a code that nobody has used for its whole life.
        await using var big = await Screen(server);
        await big.Next("code");
        await big.Send(new { t = "to", seat = 0, m = new { text = new string('x', 3000) } });
        await big.Closed();
        await app.UseSettings(new() { ["PairingIdleMinutes"] = "0" });
        await server.Services.GetRequiredService<BillionaireKart.Server.Settings.SettingsService>().LoadAsync();
        await using var idle = await Screen(server);
        await idle.Refused("expired");
        await server.DisposeAsync();
        keys.Delete(true);
    }
}
