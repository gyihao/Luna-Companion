// SPDX-License-Identifier: MPL-2.0
using System;

// Compiled only for tests. This assembly contains no platform imports.
sealed class Synthetic : IForeground
{
    static readonly Rect screen = new Rect { left = -2560, top = -240, right = 0, bottom = 1200 };
    int selected, names, geometry, titles;
    uint owner;
    bool read;
    public bool Select(uint value)
    {
        selected++;
        owner = value;
        read = false;
        return WindowRules.Eligible(owner, 42, true, false, "Synthetic");
    }
    public bool IsSelf(uint value) { return value == 42; }
    public bool StillCurrent() { return owner != 43 && owner != 57 && !(owner == 58 && read); }
    public string BaseName()
    {
        names++;
        switch (owner)
        {
            case 44: return null;
            case 50: case 57: case 58: case 59: return "NoTePaD.exe";
            case 51: case 60: case 61: case 62: return "CODE.exe";
            case 52: return "notepad++.exe";
            case 53: return "Krita.exe";
            case 54: return "SumatraPDF.exe";
            case 55: return "msedge.exe";
            case 56: return "WeChat.exe";
            case 63: return "Cursor.exe";
            case 64: return "WINWORD.EXE";
            default: return "画板.ExE";
        }
    }
    public string TitleScene()
    {
        titles++;
        read = true;
        switch (owner)
        {
            case 50: case 57: case 58: return ContextPlan.FromTitle("*测试.PY - 记事本");
            case 51: return ContextPlan.FromTitle("● 合成文件.mD — 模拟工作区 — 编辑器");
            case 52: return ContextPlan.FromTitle(@"Z:\实验\合成文件.txt - Notepad++");
            case 59: return ContextPlan.FromTitle(null);
            case 60: return ContextPlan.FromTitle("测试.pdf - 模拟工作区");
            case 61: return ContextPlan.FromTitle("测试.pdf.tmp - 文件夹.md - 编辑器");
            case 62: return ContextPlan.FromTitle(new string('a', 512) + ".txt");
            default: return ContextPlan.FromTitle("不许读取.PY");
        }
    }
    public Bounds Fullscreen() { geometry++; return WindowRules.Fullscreen(screen, screen, false, 0); }

    static int Main()
    {
        if (WindowRules.Eligible(1, 2, false, false, "Hidden") ||
            WindowRules.Eligible(1, 2, true, true, "Minimized") ||
            WindowRules.Eligible(1, 2, true, false, "WorkerW") ||
            WindowRules.Eligible(1, 2, true, false, "Shell_SecondaryTrayWnd")) return 1;
        const int frame = 0x00C40000;
        Rect client = screen;
        client.bottom -= 48;
        if (WindowRules.Fullscreen(client, screen, true, frame) != null) return 2;
        client.bottom = screen.bottom - 1;
        if (WindowRules.Fullscreen(client, screen, false, 0) != null) return 3;
        if (WindowRules.Fullscreen(screen, screen, true, frame) != null) return 4;
        if (WindowRules.Fullscreen(screen, screen, true, 0) == null) return 5;
        client = screen;
        client.right += 1920;
        if (WindowRules.Fullscreen(client, screen, false, 0) != null) return 6;
        if (WindowRules.Fullscreen(screen, screen, false, 0) == null) return 7;

        var source = new Synthetic();
        Protocol.Run(source);
        Console.Error.WriteLine("{0} {1} {2} {3}", source.selected, source.names, source.geometry, source.titles);
        return 0;
    }
}
