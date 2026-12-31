// SPDX-License-Identifier: MPL-2.0
using System;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;

// Never include an observed name, title, window identifier or error in a reply.
[DataContract]
sealed class Request
{
    [DataMember(IsRequired = true)] public long id;
    [DataMember(IsRequired = true)] public uint pid;
    [DataMember(IsRequired = true)] public bool screen;
    [DataMember(IsRequired = true)] public string[] apps;
    [DataMember] public ContextPlan context;
    [DataMember] public GamePlan game;
}

[DataContract]
sealed class Bounds
{
    [DataMember] public int x, y, width, height;
}

[DataContract]
sealed class Reply
{
    [DataMember] public long id;
    [DataMember] public int app = -1;
    [DataMember] public Bounds monitor;
    [DataMember(EmitDefaultValue = false)] public string scene;
    [DataMember(EmitDefaultValue = false)] public int? gameIndex;
    [DataMember(EmitDefaultValue = false)] public bool self;
}

struct Rect
{
    public int left, top, right, bottom;
}

static class WindowRules
{
    public static bool Eligible(uint owner, uint pid, bool visible, bool minimized, string windowClass)
    {
        if (pid == 0 || owner == pid || !visible || minimized || String.IsNullOrEmpty(windowClass)) return false;
        switch (windowClass)
        {
            case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd":
            case "NotifyIconOverflowWindow": case "TopLevelWindowForOverflowXamlIsland": case "#32769": return false;
            default: return true;
        }
    }

    // Compare physical client edges, never the outer shadow or the work area.
    // A one-pixel inset can be the auto-hidden taskbar's activation strip.
    public static Bounds Fullscreen(Rect client, Rect display, bool maximized, int style)
    {
        const int caption = 0x00C00000, thickFrame = 0x00040000;
        if (maximized && (style & (caption | thickFrame)) != 0) return null;
        if (display.right <= display.left || display.bottom <= display.top ||
            client.left != display.left || client.top != display.top ||
            client.right != display.right || client.bottom != display.bottom) return null;
        return new Bounds { x = display.left, y = display.top,
            width = display.right - display.left, height = display.bottom - display.top };
    }
}

// There is exactly one foreground sample per request, with independent access
// to its client geometry and executable basename. No background polling.
interface IForeground
{
    bool Select(uint owner);
    bool IsSelf(uint owner);
    string BaseName();
    string TitleScene();
    Bounds Fullscreen();
    bool StillCurrent();
}

static class Protocol
{
    static readonly DataContractJsonSerializer decoder = new DataContractJsonSerializer(typeof(Request));
    static readonly DataContractJsonSerializer encoder = new DataContractJsonSerializer(typeof(Reply));
    static readonly UTF8Encoding utf8 = new UTF8Encoding(false);

    static Reply Sample(string line, IForeground source)
    {
        long id = 0;
        try
        {
            Request request;
            using (var input = new MemoryStream(utf8.GetBytes(line)))
                request = (Request)decoder.ReadObject(input);
            id = request.id;
            string[] apps = request.apps;
            bool classify = request.context != null && request.context.Valid();
            bool game = request.game != null && request.game.Valid();
            if (id > 0 && request.pid > 0 && apps != null && apps.Length <= 64 &&
                (request.screen || apps.Length > 0 || classify || game))
            {
                if (!source.Select(request.pid))
                {
                    if (game && source.IsSelf(request.pid)) return new Reply { id = id, gameIndex = -1, self = true };
                    return new Reply { id = id };
                }
                var result = new Reply { id = id };
                if (request.screen) result.monitor = source.Fullscreen();
                if (result.monitor != null) classify = false;
                if (apps.Length > 0 || classify || game)
                {
                    string name = source.BaseName();
                    if (!String.IsNullOrEmpty(name) && name.Length <= 255)
                    {
                        result.app = Array.FindIndex(apps, app => String.Equals(app, name, StringComparison.OrdinalIgnoreCase));
                        if (game && result.app < 0) result.gameIndex = request.game.Match(name);
                        if (classify && result.app < 0 && (!game || result.gameIndex == -1))
                            result.scene = request.context.Scene(name, source);
                    }
                }
                if (source.StillCurrent()) return result;
            }
        }
        catch (Exception) { /* Malformed input or a disappearing window. */ }
        return new Reply { id = id };
    }

    public static void Run(IForeground source)
    {
        try
        {
            using (var input = new StreamReader(Console.OpenStandardInput(), utf8))
            using (var output = Console.OpenStandardOutput())
            {
                string line;
                while ((line = input.ReadLine()) != null)
                {
                    encoder.WriteObject(output, Sample(line, source));
                    output.WriteByte(10);
                    output.Flush();
                }
            }
        }
        catch (IOException) { /* Parent closed the pipe. */ }
    }
}
