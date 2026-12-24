using static BillionaireKart.Server.Desk.Pictures;

namespace BillionaireKart.Server.Desk;

/// <summary>
/// Any steps, one after another: how many people did the first, how many of those did the second after it, and so on, over all their visits. Which steps is in
/// the address as "found.opened.started", and the group whose people are shown after a "~": "s2" stopped at the second, "d2" did it, and "s2+120" shows more of them.
/// </summary>
public static class StepsPicture
{
    const int Most = 6;
    /// <param name="Is">Whether something somebody did is this step. The step before it is there for the ones that mean a later day.</param>
    sealed record Step(string Key, string Name, string Group, Func<Deed, Deed?, bool> Is)
    {
        public Step(string group, string key) : this(key, Deeds.Words[key], group, (d, _) => d.Kind == key) { }
        public Step(string group, string key, string name, Func<Deed, bool> it) : this(key, name, group, (d, _) => it(d)) { }
    }
    static readonly string[] Pages = ["front", "guide", "directory", "quiz", "license", "support", "bench", "tvguide", "download"];
    static readonly IReadOnlyList<Step> All =
    [
        new("Arriving", "found", "Found the game", _ => true), new("Arriving", "website", "Read a page of the website", d => Pages.Contains(d.Kind)), new("Arriving", "front"), new("Arriving", "cardsracers", "Saw the racers on the front page", d => d.Kind == "cards:racers"), new("Arriving", "cardstracks", "Saw the tracks on the front page", d => d.Kind == "cards:tracks"),
        new("Arriving", "guide"), new("Arriving", "directory"), new("Arriving", "preview"), new("Arriving", "quiz"), new("Arriving", "license"), new("Arriving", "support"), new("Arriving", "bench"), new("Arriving", "play"),
        new("In the game", "opened"), new("In the game", "menu"), new("In the game", "racers"), new("In the game", "tracks"), new("In the game", "cups"), new("In the game", "howto"), new("In the game", "items"), new("In the game", "records"), new("In the game", "options"),
        new("Racing", "started"), new("Racing", "quarter", "Drove a quarter of a race", d => d.Kind == "quarter"), new("Racing", "half", "Drove half a race", d => d.Kind == "half"), new("Racing", "most", "Drove three quarters of a race", d => d.Kind == "most"), new("Racing", "finished"), new("Racing", "won", "Won a race", d => d.Kind == "finished" && d.R!.Place == 1),
        new("Racing", "again", "Raced again", d => d.Kind == "started" && !d.R!.First), new("Racing", "quit"), new("Racing", "restarted"), new("Racing", "cup"), new("Racing", "cupdone"), new("Racing", "trial", "Started a time trial", d => d.Kind == "started" && d.R!.Mode == "timetrial"),
        new("Online", "online"), new("Online", "room"), new("Online", "raced", "Raced online", d => d.Kind == "started" && d.R!.Online), new("Online", "invited"), new("Online", "lost"),
        new("On a TV", "tvguide"), new("On a TV", "tvon"), new("On a TV", "tvrace", "Started a race on a TV", d => d.Kind == "started" && d.R!.OnTv), new("On a TV", "tvdone", "Finished a race on a TV", d => d.Kind == "finished" && d.R!.OnTv), new("On a TV", "tvfail"), new("On a TV", "padjoin"), new("On a TV", "pad"),
        new("Sharing", "shared"), new("Sharing", "trackshare"), new("Sharing", "challenge"),
        new("Getting the app", "offered", "Was offered the app", d => d.Kind == "offered"), new("Getting the app", "pressed", "Pressed the offer", d => d.Kind == "pressed"), new("Getting the app", "getapp"), new("Getting the app", "download"), new("Getting the app", "fetched"), new("Getting the app", "installed"), new("Getting the app", "inapp", "Played in our app or from the Home Screen", d => d.Kind == "opened" && d.V.App is "our app" or "Home Screen"),
        new("returned", "Came back another day", "Later", (d, before) => d.Kind == "opened" && d.V.Day > (before?.V.Day ?? d.V.P!.FirstPlayed)), new("Later", "crash"),
    ];
    static readonly Dictionary<string, Step> ByKey = All.ToDictionary(s => s.Key);
    static readonly (string Name, string Steps)[] Ready =
    [
        ("First race", "found.opened.started.finished.again"), ("From the website", "website.play.opened.started.finished"), ("Driver quiz", "quiz.license.play.opened.started"), ("Through a race", "started.quarter.half.most.finished"), ("Coming back", "opened.finished.returned.returned"),
        ("Going online", "opened.online.room.raced"), ("Onto a TV", "opened.tvon.tvrace.tvdone"), ("Sharing", "finished.shared.returned"), ("Cups", "menu.cup.finished.cupdone"), ("Getting the app", "opened.offered.pressed.inapp"),
    ];

    /// <summary>What the address asks for. Whatever is unknown in it is left out, and with fewer than two steps it is the first ready one.</summary>
    static (string[] Steps, char Of, int At, int Show) Asked(View v)
    {
        var parts = (v.Ask.And ?? "").Split('~'); var steps = parts[0].Split('.').Where(ByKey.ContainsKey).Take(Most).ToArray(); if (steps.Length < 2) steps = Ready[0].Steps.Split('.');
        var group = (parts.Length > 1 ? parts[1] : "").Split('+'); int show = group.Length > 1 && int.TryParse(group[1], out int k) ? k : 0;
        return group[0].Length > 1 && group[0][0] is ('s' or 'd') && int.TryParse(group[0][1..], out int n) && n >= 1 && n <= steps.Length ? (steps, group[0][0], n - 1, show) : (steps, ' ', -1, 0);
    }

    /// <summary>For each person who did the first step, when they did each one, as far as they got.</summary>
    sealed record Walk(Person P, List<Deed> Did);
    static List<Walk> Of(View v, string[] steps) => v.Book.Keep($"steps:{string.Join('.', steps)}:{KeyOf(v)}", () =>
    {
        var visits = v.Scope.Rows(From.Everything).Cast<Visit>().GroupBy(x => x.P!); var deeds = Deeds.Of(v.Book); var way = steps.Select(s => ByKey[s]).ToArray(); var all = new List<Walk>();
        foreach (var g in visits)
        {
            var seen = g.ToHashSet(); var races = g.SelectMany(v.Scope.RacesOf).ToHashSet(); var did = new List<Deed>();
            foreach (var d in deeds[g.Key])
            {
                // coming and going are not in a visit's own story
                if (!seen.Contains(d.V) || d.Kind is Deeds.Left or Deeds.Never or Deeds.Later or Deeds.Another or Deeds.Now || d.R != null && !races.Contains(d.R)) continue;
                // one thing can be two different steps: a first race that was also won. The same step twice is two things.
                while (did.Count < way.Length && way[did.Count].Is(d, did.Count > 0 ? did[^1] : null)) { did.Add(d); if (did.Count < way.Length && way[did.Count] == way[did.Count - 1]) break; }
                if (did.Count == way.Length) break;
            }
            if (did.Count > 0) all.Add(new(g.Key, did));
        }
        return all;
    });

    public static Markup Says(View v)
    {
        var steps = Asked(v).Steps; var all = Of(v, steps); if (all.Count == 0) return Markup.Of($"{Nothing}"); var n = Say.Num(all.Count(w => w.Did.Count == steps.Length));
        return Markup.Of($"<b>{n}</b> of {Say.Num(all.Count)} {(string.Join('.', steps) == Ready[0].Steps ? "raced, finished, and raced again" : Say.Low(Name(steps, steps.Length - 1)))}");
    }
    public static Markup Small(View v)
    {
        var steps = Asked(v).Steps; var all = Of(v, steps); double most = Math.Max(1, all.Count), h = 34.0 / steps.Length;
        return Thumb(steps.Select((_, i) => Box(0, i * h + .8, 88, h - 2.2, "var(--base)", .35) + Box(0, i * h + .8, all.Count(w => w.Did.Count > i) / most * 88, h - 2.2, "var(--accent)")));
    }

    static string Name(string[] steps, int i) => ByKey[steps[i]].Name + (steps.Take(i).Contains(steps[i]) ? ", again" : "");
    static string Gap(double minutes) => minutes < 1 ? "within a minute" : "after " + (minutes < 60 * 24 ? Say.Minutes(minutes) : Say.Many((int)Math.Round(minutes / 60 / 24), "day"));

    public static Markup Large(View v)
    {
        var (steps, of, chosen, show) = Asked(v); var all = Of(v, steps); if (!v.Scope.Rows(From.Everything).Any()) return None(v, "Nobody like that.", "Nobody has found the game yet.");
        int[] n = [.. steps.Select((_, i) => all.Count(w => w.Did.Count > i))]; double most = Math.Max(1, n[0]); var now = string.Join('.', steps); Ask To(IEnumerable<string> s, string more = "") => v.Ask with { And = string.Join('.', s) + more };
        var ready = Ready.Select(r => Markup.Of($"<a href=\"{v.Ask with { And = r.Steps == Ready[0].Steps ? null : r.Steps }}\" data-k=\"st-{r.Steps}\" data-stay{(r.Steps == now ? Markup.Raw(" aria-current=\"true\"") : null)}>{r.Name}</a>"));

        // the picker of one step is a list of addresses, so choosing in it is going there
        Markup Pick(int i)
        {
            string Address(string key) => To(i < steps.Length ? steps.Select((s, k) => k == i ? key : s) : steps.Append(key)).ToString(); var cur = i < steps.Length ? steps[i] : null;
            return Markup.Of($"<label class=\"pk {(cur == null ? "add" : "")}\"><span class=\"vh\">{(cur == null ? "Another step" : $"Step {i + 1}")}</span><select data-go data-k=\"st-pick{i}\">{(cur == null ? Markup.Raw("<option selected disabled>Then…</option>") : null)}{All.GroupBy(s => s.Group).Select(g => Markup.Of($"<optgroup label=\"{g.Key}\">{g.Select(s => Markup.Of($"<option value=\"{Address(s.Key)}\"{(s.Key == cur ? Markup.Raw(" selected") : null)}>{s.Name}</option>"))}</optgroup>"))}</select></label>");
        }
        Markup Open(char which, int i)
        {
            if (of != which || chosen != i) return Markup.Empty; var who = all.Where(w => which == 's' ? w.Did.Count == i + 1 : w.Did.Count > i).OrderByDescending(w => w.Did[^1].At).ToList();
            var head = which == 'd' ? $"{Say.People(who.Count)} got here" : $"{Say.People(who.Count)} stopped here"; var last = who.ToDictionary(w => w.P, w => Say.When(w.Did[which == 's' ? w.Did.Count - 1 : i].At));
            return Markup.Of($"<section class=\"bh st-who\"><header><h2>{head}</h2><a class=\"ib\" href=\"{To(steps)}\" data-stay data-close data-k=\"st-shut\" aria-label=\"Close\">{Draw.Icon("close")}</a></header>{Folk(v, [.. who.Select(w => w.P)], more => To(steps, $"~{which}{i + 1}+{more}"), show, p => last[p])}</section>");
        }
        Markup Row(int i)
        {
            var between = i == 0 ? [] : all.Where(w => w.Did.Count > i).Select(w => (w.Did[i].At - w.Did[i - 1].At).TotalMinutes).Order().ToArray(); var usual = between.Length >= 5 ? Gap(between[between.Length / 2]) : null; int stopped = i + 1 < steps.Length ? n[i] - n[i + 1] : 0; bool here = of == 's' && chosen == i, did = of == 'd' && chosen == i;
            var faces = stopped is > 0 and <= 8 ? Markup.Of($"<span class=\"st-f\">{all.Where(w => w.Did.Count == i + 1).Take(8).Select(w => Draw.Face(w.P, 20, flag: false, dot: false))}</span>") : null; var share = i > 0 && n[i] > 0 ? Share(n[i], n[0]) : "";
            return Markup.Of($"""
                <li><div class="st-r">{Pick(i)}{(steps.Length > 2 ? Markup.Of($"<a class=\"ib st-x\" href=\"{To(steps.Where((_, k) => k != i))}\" data-stay data-k=\"st-x{i}\" aria-label=\"Take out “{Name(steps, i)}”\">{Draw.Icon("close")}</a>") : null)}<span class="st-t m s">{(usual != null ? $"usually {usual}" : "")}</span>{(n[i] > 0 ? Markup.Of($"<a class=\"st-n n\" href=\"{(did ? To(steps) : To(steps, $"~d{i + 1}"))}\" data-stay data-k=\"st-d{i}\" aria-expanded=\"{(did ? "true" : "false")}\" aria-label=\"{Name(steps, i)}: {Say.People(n[i])}\">") : Markup.Raw("<span class=\"st-n n\">"))}{(share.Length > 0 ? Markup.Of($"<small>{share}</small>") : null)}<b>{Say.Num(n[i])}</b>{Markup.Raw(n[i] > 0 ? "</a>" : "</span>")}</div>
                <div class="st-b" aria-hidden="true">{(n[i] > 0 ? Markup.Of($"<i style=\"width:{N(n[i] / most * 100)}%\"></i>") : null)}</div>{Open('d', i)}
                {(i + 1 == steps.Length ? null : stopped > 0 ? Markup.Of($"<a class=\"st-s\" href=\"{(here ? To(steps) : To(steps, $"~s{i + 1}"))}\" data-stay data-k=\"st-s{i}\" aria-expanded=\"{(here ? "true" : "false")}\">{faces}<span><b class=\"n\">{Say.Num(stopped)}</b> stopped here</span></a>") : Markup.Of($"<span class=\"st-s none\">{(n[i] == 0 ? "" : "Nobody stopped here")}</span>"))}{Open('s', i)}</li>
                """);
        }
        return Markup.Of($"<nav class=\"st-ready\" aria-label=\"Ready steps\">{ready}</nav><ol class=\"st\">{steps.Select((_, i) => Row(i))}{(steps.Length < Most ? Markup.Of($"<li><div class=\"st-r\">{Pick(steps.Length)}</div></li>") : null)}</ol>");
    }
}
