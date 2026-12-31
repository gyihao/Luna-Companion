// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

[Flags]
enum LocalPlayer { None = 0, Aimp = 1, Bili = 2 }

[DataContract]
sealed class MediaReply
{
    [DataMember] public long id;
    [DataMember] public bool playing;
    [DataMember(EmitDefaultValue = false)] public string kind, title, artist;
}

// Resolve members on the declared WinRT types. Runtime instances may be
// opaque COM wrappers. Request the manager just once, then only sample the
// current session when the parent asks, without subscribing to OS events.
sealed class MediaProbe
{
    readonly object manager;
    readonly MethodInfo current, playback;
    readonly PropertyInfo status;

    public MediaProbe(Type managerType)
    {
        manager = Await(managerType.GetMethod("RequestAsync"), null, 2500);
        current = managerType.GetMethod("GetCurrentSession");
        playback = current.ReturnType.GetMethod("GetPlaybackInfo");
        status = playback.ReturnType.GetProperty("PlaybackStatus");
    }

    static object Await(MethodInfo request, object target, int timeout)
    {
        Type asyncType = request.ReturnType;
        PropertyInfo state = asyncType.GetInterface("IAsyncInfo").GetProperty("Status");
        object operation = request.Invoke(target, null);
        var elapsed = Stopwatch.StartNew();
        while (true)
        {
            string value = state.GetValue(operation, null).ToString();
            if (value == "Completed") break;
            if (value != "Started" || elapsed.ElapsedMilliseconds >= timeout)
                throw new InvalidOperationException();
            Thread.Sleep(25);
        }
        return asyncType.GetMethod("GetResults").Invoke(operation, null);
    }

    static string Label(Type type, object properties, string field)
    {
        string value = type.GetProperty(field).GetValue(properties, null) as string;
        if (String.IsNullOrWhiteSpace(value) || value.Length > 128) return null;
        foreach (char c in value)
            if (Char.IsControl(c) || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) return null;
        return value.Trim();
    }

    // Executable names are exact. Only SMTC may also supply a path, a
    // desktop app ID, or a package family plus its application entry.
    public static LocalPlayer Identify(string value, bool sourceId, LocalPlayer allowed)
    {
        if (String.IsNullOrEmpty(value) || value.Length > 512) return LocalPlayer.None;
        const RegexOptions flags = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
        if (sourceId) value = value.Substring(value.LastIndexOf('\\') + 1);
        if ((allowed & LocalPlayer.Bili) != 0)
        {
            if (Regex.IsMatch(value, @"^(?:bilibili|哔哩哔哩)\.exe\z", flags)) return LocalPlayer.Bili;
            if (sourceId && Regex.IsMatch(value,
                @"^(?:bilibili(?:\.(?:bilibili|uwp|desktop))?|哔哩哔哩|com\.bilibili\.app|tv\.danmaku\.bili)" +
                @"(?:_[a-z0-9]{13}![a-z0-9.\-]+)?\z", flags)) return LocalPlayer.Bili;
        }
        if ((allowed & LocalPlayer.Aimp) != 0)
        {
            if (sourceId && String.Equals(value, "AIMP.AIMP", StringComparison.OrdinalIgnoreCase)) return LocalPlayer.Aimp;
            if (sourceId && !value.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) value += ".exe";
            if (Regex.IsMatch(value, @"^AIMP(?:3|4|5|64)?\.exe\z", flags)) return LocalPlayer.Aimp;
        }
        return LocalPlayer.None;
    }

    string SourceId(object session)
    {
        try
        {
            return current.ReturnType.GetProperty("SourceAppUserModelId").GetValue(session, null) as string;
        }
        catch (Exception) { return null; }
    }

    // Opaque app IDs do not reliably imply an executable name. With a
    // private list, admit only exact basenames and known player aliases.
    static bool Permitted(string source, HashSet<string> exclude, LocalPlayer blocked)
    {
        if (String.IsNullOrEmpty(source) || source.Length > 512) return false;
        string name = source.Substring(source.LastIndexOf('\\') + 1);
        if (exclude.Contains(name)) return false;
        LocalPlayer known = Identify(name, true, LocalPlayer.Aimp | LocalPlayer.Bili);
        if (known != LocalPlayer.None) return (blocked & known) == 0;
        return name.Length > 4 && name.Length <= 255 && name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) &&
            name == name.Trim() && name.IndexOfAny(Path.GetInvalidFileNameChars()) < 0 && !name.Contains("!");
    }

    public static bool Sustained(float first, float next)
    {
        return first > 0.0001f && first <= 1f && next > 0.0001f && next <= 1f;
    }

    public static MediaReply WithOutput(MediaReply result, LocalPlayer allowed, Func<LocalPlayer, LocalPlayer> output)
    {
        if (allowed == LocalPlayer.None) return result;
        LocalPlayer detected = output(allowed) & allowed;
        if (detected != LocalPlayer.None)
        {
            result.playing = true;
            result.kind = (detected & LocalPlayer.Bili) != 0 ? "video" : "music";
        }
        return result;
    }

    public MediaReply Sample(long id, bool music, bool video, bool metadata,
        LocalPlayer allowed, Func<LocalPlayer, LocalPlayer> output, HashSet<string> exclude, LocalPlayer blocked)
    {
        var result = new MediaReply { id = id };
        object session = current.Invoke(manager, null);
        if (session == null) return WithOutput(result, allowed, output);
        string sourceId = exclude.Count > 0 ? SourceId(session) : null;
        if (exclude.Count > 0 && !Permitted(sourceId, exclude, blocked))
            return WithOutput(result, allowed, output);
        object info = playback.Invoke(session, null);
        result.playing = info != null && status.GetValue(info, null).ToString() == "Playing";
        // A paused player's residual peak must not wake it. A different
        // player may still be running outside the current SMTC session.
        if (!result.playing)
        {
            if (allowed != LocalPlayer.None) allowed &= ~Identify(sourceId ?? SourceId(session), true, allowed);
            return WithOutput(result, allowed, output);
        }
        if (!music && !video) return result;

        string kind = "";
        try
        {
            PropertyInfo property = playback.ReturnType.GetProperty("PlaybackType");
            object hint = property == null ? null : property.GetValue(info, null);
            if (hint != null) kind = hint.ToString();
        }
        catch (Exception) { /* Some clients expose no usable playback type. */ }

        if (kind == "Video") result.kind = "video";
        else
        {
            LocalPlayer check = kind == "Music" ? allowed & LocalPlayer.Bili : allowed;
            LocalPlayer source = check == LocalPlayer.None ? LocalPlayer.None : Identify(sourceId ?? SourceId(session), true, check);
            if (source == LocalPlayer.Bili) result.kind = "video";
            else if (kind == "Music" || source == LocalPlayer.Aimp)
            {
                // A client may be audible but have no current SMTC session.
                // Never attach the other player's title to that signal.
                result.kind = "music";
                WithOutput(result, allowed & LocalPlayer.Bili, output);
                if (result.kind == "video") return result;
            }
            else
            {
                result.kind = "unknown";
                return WithOutput(result, allowed, output);
            }
        }
        if (!metadata || (result.kind == "music" ? !music : !video)) return result;
        try
        {
            MethodInfo read = current.ReturnType.GetMethod("TryGetMediaPropertiesAsync");
            object values = Await(read, session, 650);
            Type type = read.ReturnType.GetMethod("GetResults").ReturnType;
            result.title = Label(type, values, "Title");
            if (result.kind == "music") result.artist = Label(type, values, "Artist");
        }
        catch (Exception) { /* Optional fields never invalidate playback. */ }
        return result;
    }
}

static class MediaProtocol
{
    // Legacy requests contain only the id. Typed requests have three strict
    // boolean fields in the order written by the single parent probe.
    // Normalized executable names never need JSON quote/backslash escapes.
    const string name = @"""(?<exe>[^""\\]{5,255})""";
    static readonly Regex request = new Regex(@"^\s*\{\s*""id""\s*:\s*([1-9][0-9]{0,15})(?:,""music"":(true|false),""video"":(true|false),""metadata"":(true|false)(?:,""aimp"":(true))?(?:,""bili"":(true))?)?" +
        @"(?:,""exclude"":\[" + name + "(?:," + name + @"){0,63}\])?\s*\}\s*$");
    static readonly DataContractJsonSerializer encoder = new DataContractJsonSerializer(typeof(MediaReply));

    public static int Run(Func<Type> resolve, Func<LocalPlayer, LocalPlayer> outputCheck)
    {
        try
        {
            var utf8 = new UTF8Encoding(false);
            using (var input = new StreamReader(Console.OpenStandardInput(), utf8))
            using (var output = new StreamWriter(Console.OpenStandardOutput(), utf8))
            {
                MediaProbe probe = null;
                string line;
                while ((line = input.ReadLine()) != null)
                {
                    if (line.Length > 128 + 64 * 258) return 1;
                    Match match = request.Match(line);
                    if (!match.Success || long.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture) > 9007199254740991L)
                        return 1;
                    long id = long.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture);
                    bool music = match.Groups[2].Value == "true";
                    bool video = match.Groups[3].Value == "true";
                    LocalPlayer allowed = LocalPlayer.None;
                    if (music && match.Groups[5].Success) allowed |= LocalPlayer.Aimp;
                    if (video && match.Groups[6].Success) allowed |= LocalPlayer.Bili;
                    var exclude = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    LocalPlayer blocked = LocalPlayer.None;
                    foreach (Capture item in match.Groups["exe"].Captures)
                    {
                        string exe = item.Value;
                        if (exe != exe.Trim() || !exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ||
                            exe.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || !exclude.Add(exe)) return 1;
                        blocked |= MediaProbe.Identify(exe, false, LocalPlayer.Aimp | LocalPlayer.Bili);
                    }
                    allowed &= ~blocked;
                    MediaReply reply;
                    try
                    {
                        if (probe == null) probe = new MediaProbe(resolve());
                        reply = probe.Sample(id, music, video, match.Groups[4].Value == "true", allowed, outputCheck, exclude, blocked);
                    }
                    catch (Exception)
                    {
                        // Audio-only fallback can keep the pipe alive. Do not
                        // keep polling a disconnected session manager with it.
                        probe = null;
                        reply = MediaProbe.WithOutput(new MediaReply { id = id }, allowed, outputCheck);
                        if (!reply.playing) throw;
                    }
                    using (var bytes = new MemoryStream())
                    {
                        encoder.WriteObject(bytes, reply);
                        // Escaped surrogate pairs can take a short title past
                        // the bounded response size. Prefer the bare signal.
                        if (bytes.Length > 1023)
                        {
                            bytes.SetLength(0);
                            reply.title = reply.artist = null;
                            encoder.WriteObject(bytes, reply);
                        }
                        output.Write(utf8.GetString(bytes.ToArray()));
                    }
                    output.Write('\n');
                    output.Flush();
                }
            }
            return 0;
        }
        catch (Exception) { return 2; } // No session details or native diagnostics on either pipe.
    }
}
