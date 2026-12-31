// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.Runtime.Serialization;
using System.Text.RegularExpressions;

// A separate opt-in plan, not a general-purpose window inspector. Keep
// untrusted fields boxed until validated: JSON "true" must never opt in.
[DataContract]
sealed class ContextPlan
{
    [DataMember] public object titles;
    [DataMember] public object exclude;

    static readonly char[] invalid = System.IO.Path.GetInvalidFileNameChars();
    static readonly Regex reserved = new Regex(@"^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[0-9¹²³]) *\.",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public bool Valid()
    {
        return titles is bool && ValidNames(exclude as object[]);
    }

    public static bool ValidNames(object[] entries)
    {
        if (entries == null || entries.Length > 64) return false;
        if (entries.Length == 0) return true;
        var seen = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        foreach (object item in entries)
        {
            string name = item as string;
            if (String.IsNullOrEmpty(name) || name.Length > 255 || name != name.Trim() ||
                !name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ||
                name.IndexOfAny(invalid) >= 0 || reserved.IsMatch(name) || seen.ContainsKey(name))
                return false;
            seen.Add(name, true);
            bool stem = false;
            for (int i = 0; i < name.Length; i++)
            {
                char c = name[i];
                if (i < name.Length - 4 && c != '.' && !Char.IsWhiteSpace(c)) stem = true;
                if (Char.IsControl(c) || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069))
                    return false;
                if (Char.IsSurrogate(c))
                {
                    if (!Char.IsSurrogatePair(name, i)) return false;
                    i++;
                }
            }
            if (!stem) return false;
        }
        return true;
    }

    public string Scene(string name, IForeground source)
    {
        foreach (string item in (object[])exclude)
            if (String.Equals(item, name, StringComparison.OrdinalIgnoreCase)) return null;
        string fallback;
        switch (name.ToUpperInvariant())
        {
            case "CODE.EXE": case "NOTEPAD++.EXE": fallback = "coding"; break;
            case "NOTEPAD.EXE": fallback = "writing"; break;
            case "CODE - INSIDERS.EXE": case "CURSOR.EXE": case "DEVENV.EXE": case "IDEA64.EXE":
            case "PYCHARM64.EXE": case "WEBSTORM64.EXE": case "RIDER64.EXE": return "coding";
            case "KRITA.EXE": case "PHOTOSHOP.EXE": case "MSPAINT.EXE":
            case "CLIPSTUDIOPAINT.EXE": case "ILLUSTRATOR.EXE": return "drawing";
            case "WINWORD.EXE": case "WPS.EXE": case "TYPORA.EXE": case "OBSIDIAN.EXE": return "writing";
            case "SUMATRAPDF.EXE": case "ACROBAT.EXE": case "ACRORD32.EXE":
            case "CALIBRE.EXE": case "EBOOK-VIEWER.EXE": return "reading";
            default: return null;
        }
        // Only the three editors above reach this branch. Check the original
        // handle + PID before the read and again before emitting the reply.
        if (!(bool)titles || !source.StillCurrent()) return fallback;
        return source.TitleScene() ?? fallback;
    }

    // Only the file suffix before the editor's first separator is relevant.
    // Never return or keep the title, document name, directory or project.
    static readonly string[] separators = { " - ", " — ", " – " };
    public static string FromTitle(string title)
    {
        if (String.IsNullOrEmpty(title) || title.Length > 512) return null;
        string first = title.Split(separators, 2, StringSplitOptions.None)[0].TrimEnd();
        int dot = first.LastIndexOf('.');
        if (dot <= 0) return null;
        switch (first.Substring(dot).ToUpperInvariant())
        {
            case ".PY": case ".JS": case ".TS": case ".JSX": case ".TSX": case ".CS":
            case ".CPP": case ".C": case ".H": case ".JAVA": case ".RS": case ".GO":
            case ".HTML": case ".CSS": case ".SQL": case ".LUA": case ".PS1": return "coding";
            case ".MD": case ".MARKDOWN": case ".TXT": case ".RTF": case ".TEX": return "writing";
            case ".PDF": case ".EPUB": return "reading";
            default: return null;
        }
    }
}

// Matched independently of title assistance. The reply contains only an
// index into this request's user-supplied list, never a process name.
[DataContract]
sealed class GamePlan
{
    [DataMember] public object games;
    [DataMember] public object exclude;

    public bool Valid()
    {
        object[] list = games as object[];
        return ContextPlan.ValidNames(list) && list.Length > 0 && ContextPlan.ValidNames(exclude as object[]);
    }

    public int Match(string name)
    {
        foreach (string item in (object[])exclude)
            if (String.Equals(item, name, StringComparison.OrdinalIgnoreCase)) return -2;
        return Array.FindIndex((object[])games, item => String.Equals((string)item, name, StringComparison.OrdinalIgnoreCase));
    }
}
