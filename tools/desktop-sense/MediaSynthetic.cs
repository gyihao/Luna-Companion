// SPDX-License-Identifier: MPL-2.0
using System;

// Only this managed stand-in is linked into the fixture. The returned
// operation exposes its status through a separate interface, just like WinRT.
enum State { Started, Completed, Canceled, Error }
interface IAsyncInfo { State Status { get; } }
interface IOperation : IAsyncInfo { FakeManager GetResults(); }
enum Playback { Closed, Opened, Changing, Stopped, Playing, Paused }

sealed class Operation : IOperation
{
    bool pending = true;
    State IAsyncInfo.Status
    {
        get
        {
            if (pending) { pending = false; return State.Started; }
            return FakeManager.State;
        }
    }
    public FakeManager GetResults()
    {
        if (pending || FakeManager.State != State.Completed) throw new InvalidOperationException();
        return new FakeManager();
    }
}

sealed class FakeInfo
{
    public Playback PlaybackStatus { get; set; }
    public string PlaybackType { get { FakeManager.hints++; return FakeManager.kind; } }
}

sealed class Song
{
    public string Title { get { return "合成标题"; } }
    public string Artist { get { FakeManager.artists++; return "合成作者"; } }
}
interface IProperties : IAsyncInfo { Song GetResults(); }
sealed class Properties : IProperties
{
    public State Status { get { return FakeManager.kind == "Music" && FakeManager.fail ? State.Error : State.Completed; } }
    public Song GetResults() { return new Song(); }
}
sealed class FakeSession
{
    public Playback status;
    public string SourceAppUserModelId
    {
        get
        {
            FakeManager.identities++;
            if (FakeManager.source == "unavailable") throw new InvalidOperationException();
            return FakeManager.source;
        }
    }
    public FakeInfo GetPlaybackInfo() { return new FakeInfo { PlaybackStatus = status }; }
    public IProperties TryGetMediaPropertiesAsync() { FakeManager.reads++; return new Properties(); }
}

sealed class FakeManager
{
    public static State State;
    public static string kind;
    public static string source, mode;
    public static int identities, peaks;
    public static int hints, reads, artists;
    public static bool fail;
    static int requests;
    int sample = -1;
    public static IOperation RequestAsync()
    {
        if (++requests > 1 && kind != "Disconnect") throw new InvalidOperationException();
        return new Operation();
    }
    public FakeSession GetCurrentSession()
    {
        if (kind == "Disconnect" && requests == 1) throw new InvalidOperationException();
        if (kind == "None") return null;
        if (kind != null) return new FakeSession { status = kind == "Pause" ? Playback.Paused : Playback.Playing };
        if (sample == -1) { sample++; return null; }
        if (sample > (int)Playback.Paused) throw new InvalidOperationException("synthetic failure");
        return new FakeSession { status = (Playback)sample++ };
    }

    static int Main(string[] args)
    {
        State = args.Length == 0 ? State.Completed : (State)Enum.Parse(typeof(State), args[0]);
        if (args.Length > 1) kind = args[1];
        fail = args.Length > 2 && args[2] == "fail";
        if (args.Length > 3) { source = args[2]; mode = args[3]; }
        int code = MediaProtocol.Run(() => typeof(FakeManager), allowed => {
            peaks++;
            LocalPlayer players = LocalPlayer.None;
            string names = args.Length > 4 ? args[4] : "AIMP.exe";
            foreach (var name in names.Split('|')) players |= MediaProbe.Identify(name, false, allowed);
            return MediaProbe.Sustained(mode == "silent" ? 0f : 0.3f, mode == "playing" ? 0.2f : 0f)
                ? players : LocalPlayer.None;
        });
        if (kind != null) Console.Error.Write("{0} {1} {2}", hints, reads, artists);
        if (mode != null) Console.Error.Write(" {0} {1}", identities, peaks);
        return code;
    }
}
