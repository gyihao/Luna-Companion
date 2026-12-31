// SPDX-License-Identifier: MPL-2.0
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

sealed partial class Windows : IGameSource
{
    delegate bool VisitWindow(IntPtr handle, IntPtr unused);
    [DllImport("user32")] static extern bool EnumWindows(VisitWindow visit, IntPtr unused);
    [DllImport("user32")] static extern IntPtr GetWindow(IntPtr handle, uint command);
    [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr handle, uint attribute, out int value, int size);

    // Z order behind the settings panel is an on-demand approximation of
    // the last app, never a persistent list of previously foreground apps.
    void IGameSource.Windows(uint owner, bool recent, Action<string, string> add)
    {
        EnumWindows(delegate(IntPtr handle, IntPtr unused) {
            if (GetWindow(handle, 4) != IntPtr.Zero || (GetWindowLong(handle, -20) & 0x80) != 0 ||
                handle == GetShellWindow() || handle == GetDesktopWindow()) return true;
            uint id;
            if (GetWindowThreadProcessId(handle, out id) == 0 || id == owner || id == 0) return true;
            var cls = new StringBuilder(256);
            if (GetClassName(handle, cls, cls.Capacity) == 0 ||
                !WindowRules.Eligible(owner, id, IsWindowVisible(handle), recent && IsIconic(handle), cls.ToString())) return true;
            int cloaked;
            if (DwmGetWindowAttribute(handle, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
            pid = id;
            string name = BaseName();
            if (name != null) add(name, "");
            // Do not silently select the next app behind an excluded one.
            return !recent;
        }, IntPtr.Zero);
    }

    string IGameSource.SteamRoot()
    {
        string key = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) as string;
        if (key == null) key = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath", null) as string;
        return (key ?? "").Replace('/', '\\').TrimEnd('\\');
    }

    static bool Local(string path)
    {
        var drive = new DriveInfo(Path.GetPathRoot(path));
        if (drive.DriveType != DriveType.Fixed && drive.DriveType != DriveType.Removable) return false;
        // Inspect parents first, before following any directory junction.
        var item = drive.RootDirectory.FullName;
        foreach (string part in path.Substring(item.Length).Split('\\'))
        {
            item = Path.Combine(item, part);
            if ((File.GetAttributes(item) & FileAttributes.ReparsePoint) != 0) return false;
        }
        return true;
    }

    string IGameSource.Read(string file)
    {
        try
        {
            if (!Local(file)) return "";
            using (var input = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                if (input.Length > 1024 * 1024) return "";
                using (var reader = new StreamReader(input, Encoding.UTF8)) return reader.ReadToEnd();
            }
        }
        catch (Exception) { return ""; }
    }

    IEnumerable<string> IGameSource.Children(string folder, string mask, bool directories)
    {
        var result = new List<string>();
        try
        {
            if (!Local(folder)) return result;
            var items = directories ? Directory.EnumerateDirectories(folder, mask) : Directory.EnumerateFiles(folder, mask);
            foreach (string item in items)
            {
                if (result.Count >= 2048) break;
                if ((File.GetAttributes(item) & FileAttributes.ReparsePoint) == 0) result.Add(item);
            }
        }
        catch (Exception) { /* An inaccessible library does not hide the rest. */ }
        return result;
    }
}
