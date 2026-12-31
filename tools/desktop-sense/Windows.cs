// SPDX-License-Identifier: MPL-2.0
using System;
using System.Runtime.InteropServices;
using System.Text;

sealed partial class Windows : IForeground
{
    struct Point { public int x, y; }
    struct MonitorInfo { public int size; public Rect display, work; public uint flags; }

    [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("shcore")] static extern int SetProcessDpiAwareness(int value);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern IntPtr GetShellWindow();
    [DllImport("user32")] static extern IntPtr GetDesktopWindow();
    [DllImport("user32")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32")] static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32")] static extern bool ClientToScreen(IntPtr window, ref Point point);
    [DllImport("user32")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("kernel32")] static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("psapi", CharSet = CharSet.Unicode)] static extern uint GetModuleBaseName(
        IntPtr process, IntPtr module, StringBuilder name, int size);

    IntPtr window;
    uint pid;
    bool? physicalCoordinates;

    static bool UsePhysicalCoordinates()
    {
        // The helper is a separate process. Never change the pet's DPI mode.
        try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return true; } // Per-monitor v2
        catch (EntryPointNotFoundException) { }
        try { return SetProcessDpiAwareness(2) == 0; }
        catch (EntryPointNotFoundException) { return false; }
        catch (DllNotFoundException) { return false; }
    }

    static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--choices") return GameChoices.Run(new Windows());
        if (args.Length != 0) return 1;
        Protocol.Run(new Windows());
        return 0;
    }

    public bool Select(uint owner)
    {
        window = GetForegroundWindow();
        if (window == IntPtr.Zero || window == GetShellWindow() || window == GetDesktopWindow() ||
            GetWindowThreadProcessId(window, out pid) == 0 || pid == owner) return false;
        var kind = new StringBuilder(256);
        return GetClassName(window, kind, kind.Capacity) > 0 &&
            WindowRules.Eligible(owner, pid, IsWindowVisible(window), IsIconic(window), kind.ToString());
    }

    public bool IsSelf(uint owner) { return pid == owner && StillCurrent(); }

    public bool StillCurrent()
    {
        uint current;
        return GetForegroundWindow() == window && GetWindowThreadProcessId(window, out current) != 0 && pid == current;
    }

    public string BaseName()
    {
        // This public API requests just the main module's filename. Avoid
        // Process.GetProcesses, full paths and fallback to stronger privileges.
        const uint query = 0x0400, read = 0x0010;
        IntPtr process = OpenProcess(query | read, false, pid);
        if (process == IntPtr.Zero) return null;
        try
        {
            var name = new StringBuilder(260);
            uint count = GetModuleBaseName(process, IntPtr.Zero, name, name.Capacity);
            return count > 0 && count <= 255 ? name.ToString() : null;
        }
        finally { CloseHandle(process); }
    }

    public string TitleScene()
    {
        // Bounded read of the already selected window. Discard truncated
        // captions rather than interpreting a cut-off suffix as a file type.
        var text = new StringBuilder(514);
        int count = GetWindowText(window, text, text.Capacity);
        return count > 0 && count <= 512 ? ContextPlan.FromTitle(text.ToString()) : null;
    }

    public Bounds Fullscreen()
    {
        if (!physicalCoordinates.HasValue) physicalCoordinates = UsePhysicalCoordinates();
        if (!physicalCoordinates.Value) return null;
        var info = new MonitorInfo { size = Marshal.SizeOf(typeof(MonitorInfo)) };
        IntPtr monitor = MonitorFromWindow(window, 0);
        Rect client;
        if (monitor == IntPtr.Zero || !GetMonitorInfo(monitor, ref info) || !GetClientRect(window, out client)) return null;
        var first = new Point { x = client.left, y = client.top };
        var last = new Point { x = client.right, y = client.bottom };
        if (!ClientToScreen(window, ref first) || !ClientToScreen(window, ref last)) return null;
        var physical = new Rect { left = Math.Min(first.x, last.x), top = first.y,
            right = Math.Max(first.x, last.x), bottom = last.y };
        return WindowRules.Fullscreen(physical, info.display, IsZoomed(window), GetWindowLong(window, -16));
    }
}
