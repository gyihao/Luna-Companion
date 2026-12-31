// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Text.RegularExpressions;

[DataContract]
sealed class GameChoice
{
    [DataMember] public string exe, name;
}

interface IGameSource
{
    void Windows(uint owner, bool recent, Action<string, string> add);
    string SteamRoot();
    string Read(string file);
    IEnumerable<string> Children(string folder, string mask, bool directories);
}

// Only the single-use --choices entry point can enumerate windows or games.
// A normal foreground sample cannot request this branch of the program.
[DataContract]
sealed class GameChoices
{
    [DataMember] public uint pid;
    [DataMember] public string source;
    [DataMember] public object exclude, quiet;

    static readonly Regex helper = new Regex(
        @"(?:^unins\d*|^uninstall|crash(?:handler|report)|redist|vcredist|dxsetup|^setup|easyanticheat|battleye|^unitycrash|^steam(?:service|webhelper)?\.exe|^cefsubprocess|^update(?:r)?\.)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    List<GameChoice> Collect(IGameSource catalog)
    {
        if (pid == 0 || !ContextPlan.ValidNames(exclude as object[]) || !ContextPlan.ValidNames(quiet as object[]))
            throw new InvalidDataException();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string exe in (object[])exclude) seen.Add(exe);
        foreach (string exe in (object[])quiet) seen.Add(exe);
        var result = new List<GameChoice>();
        Action<string, string> add = (exe, name) => {
            if (result.Count >= 2048 || !ContextPlan.ValidNames(new object[] { exe }) ||
                helper.IsMatch(exe) || !seen.Add(exe)) return;
            result.Add(new GameChoice { exe = exe, name = name ?? "" });
        };
        if (source == "running" || source == "recent") catalog.Windows(pid, source == "recent", add);
        else if (source == "steam") SteamGames.Collect(catalog, add);
        else throw new InvalidDataException();
        return result;
    }

    public static int Run(IGameSource catalog)
    {
        try
        {
            var decoder = new DataContractJsonSerializer(typeof(GameChoices));
            using (var input = Console.OpenStandardInput())
            using (var output = Console.OpenStandardOutput())
            {
                var request = (GameChoices)decoder.ReadObject(input);
                var encoder = new DataContractJsonSerializer(typeof(List<GameChoice>));
                encoder.WriteObject(output, request.Collect(catalog));
            }
            return 0;
        }
        catch (Exception) { return 1; }
    }
}

// Read only declared, installed games. No user profiles, play history,
// registry writes, client requests, shortcuts or executable inspection.
static class SteamGames
{
    static readonly Regex pair = new Regex(@"(?m)^\s*""([^""\r\n]+)""[ \t]+""((?:\\[^\r\n]|[^""\\\r\n])*)""");
    static readonly Regex local = new Regex(@"^[A-Za-z]:\\");
    static readonly Regex skip = new Regex(@"^(?:_?commonredist|redist|support|tools|engine|prereq|data|content|.*_data|resources|movies|localization|plugins|thirdparty)$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    static bool Component(string name)
    {
        return !String.IsNullOrWhiteSpace(name) && name != "." && name != ".." &&
            name.Trim() == name && !name.EndsWith(".") && name.IndexOfAny(Path.GetInvalidFileNameChars()) < 0;
    }

    static bool Root(string value)
    {
        if (String.IsNullOrEmpty(value) || !local.IsMatch(value)) return false;
        foreach (string part in value.Substring(3).Split('\\')) if (!Component(part)) return false;
        return true;
    }

    public static void Collect(IGameSource catalog, Action<string, string> add)
    {
        string root = catalog.SteamRoot();
        if (!Root(root)) return;
        var roots = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { root };
        string index = catalog.Read(Path.Combine(root, "steamapps", "libraryfolders.vdf"));
        foreach (Match entry in pair.Matches(index))
        {
            string key = entry.Groups[1].Value;
            if (key != "path" && !Regex.IsMatch(key, @"^\d+$")) continue;
            string lib = entry.Groups[2].Value.Replace(@"\\", @"\").Replace('/', '\\');
            if (Root(lib) && roots.Count < 32) roots.Add(lib);
        }
        int budget = 8192;
        foreach (string lib in roots)
        {
            string apps = Path.Combine(lib, "steamapps");
            foreach (string file in catalog.Children(apps, "appmanifest_*.acf", false))
            {
                if (--budget < 0) return;
                if (!Regex.IsMatch(Path.GetFileName(file), @"^appmanifest_\d+\.acf$")) continue;
                string title = "", folder = "";
                foreach (Match entry in pair.Matches(catalog.Read(file)))
                {
                    if (entry.Groups[1].Value == "installdir") folder = entry.Groups[2].Value;
                    if (entry.Groups[1].Value == "name") title = entry.Groups[2].Value;
                }
                if (!Component(folder)) continue;
                if (title.Length > 40) title = title.Substring(0, Char.IsHighSurrogate(title[39]) ? 39 : 40);
                int remaining = 80;
                Visit(catalog, Path.Combine(apps, "common", folder), title, add, 0, ref remaining, ref budget);
            }
        }
    }

    static void Visit(IGameSource catalog, string path, string title, Action<string, string> add,
        int depth, ref int remaining, ref int budget)
    {
        if (--remaining < 0 || --budget < 0) return;
        foreach (string exe in catalog.Children(path, "*.exe", false)) add(Path.GetFileName(exe), title);
        if (depth >= 4) return;
        foreach (string folder in catalog.Children(path, "*", true))
        {
            if (remaining <= 0 || budget <= 0) break;
            if (!skip.IsMatch(Path.GetFileName(folder))) Visit(catalog, folder, title, add, depth + 1, ref remaining, ref budget);
        }
    }
}
