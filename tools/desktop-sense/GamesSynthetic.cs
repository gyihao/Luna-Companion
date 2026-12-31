// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.IO;

// Isolated catalog. No registry, directory, process, audio or window APIs.
sealed class GamesSynthetic : IGameSource
{
    public void Windows(uint owner, bool recent, Action<string, string> add)
    {
        add("Game.exe", "");
        if (!recent)
        {
            add("GAME.EXE", "");
            add("Private.exe", "");
            add("Quiet.exe", "");
            add("UnityCrashHandler64.exe", "");
            add("Second.exe", "");
        }
    }
    public string SteamRoot() { return @"C:\LocalSteam"; }
    public string Read(string file)
    {
        switch (file)
        {
            case @"C:\LocalSteam\steamapps\libraryfolders.vdf":
                return "\"libraryfolders\"\n{\n\"path\" \"D:\\\\SteamLibrary\"\n\"path\" \"\\\\\\\\remote\\\\x\"\n}";
            case @"C:\LocalSteam\steamapps\appmanifest_4.acf":
                return "\"name\" \"星空\"\n\"installdir\" \"Stars\"";
            case @"D:\SteamLibrary\steamapps\appmanifest_5.acf":
                return "\"name\" \"春天\"\n\"installdir\" \"Spring\"";
            case @"D:\SteamLibrary\steamapps\appmanifest_6.acf":
                return "\"name\" \"越界\"\n\"installdir\" \"..\"";
            default: throw new InvalidOperationException();
        }
    }
    public IEnumerable<string> Children(string folder, string mask, bool directories)
    {
        if (folder.StartsWith(@"\\") || folder.Contains("..")) throw new InvalidOperationException();
        if (mask == "appmanifest_*.acf")
        {
            if (folder.StartsWith("C:")) yield return Path.Combine(folder, "appmanifest_4.acf");
            else
            {
                yield return Path.Combine(folder, "appmanifest_5.acf");
                yield return Path.Combine(folder, "appmanifest_6.acf");
            }
        }
        else if (directories)
        {
            if (folder.EndsWith("Stars")) yield return Path.Combine(folder, @"Binaries\Win64");
        }
        else if (folder.EndsWith("Win64"))
        {
            yield return Path.Combine(folder, "Stars-Win64-Shipping.exe");
            yield return Path.Combine(folder, "unins000.exe");
        }
        else if (folder.EndsWith("Spring")) yield return Path.Combine(folder, "Spring.exe");
    }
    static int Main() { return GameChoices.Run(new GamesSynthetic()); }
}
