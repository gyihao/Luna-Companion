// SPDX-License-Identifier: MPL-2.0
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Optional Core Audio fallback. No audio client or capture buffer is
// created. Query scalar peaks only for explicitly enabled players.
static class PlayerOutput
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class DeviceEnumerator {}

    // Unused methods preserve the order of the Windows COM vtables.
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        void EnumAudioEndpoints();
        void GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        void Activate(ref Guid iid, int context, IntPtr parameters, out IAudioSessionManager2 manager);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2
    {
        void GetAudioSessionControl();
        void GetSimpleAudioVolume();
        void GetSessionEnumerator(out IAudioSessionEnumerator sessions);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator
    {
        void GetCount(out int count);
        void GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
    }

    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2
    {
        void GetState(out int state);
        void GetDisplayName();
        void SetDisplayName();
        void GetIconPath();
        void SetIconPath();
        void GetGroupingParam();
        void SetGroupingParam();
        void RegisterAudioSessionNotification();
        void UnregisterAudioSessionNotification();
        void GetSessionIdentifier();
        void GetSessionInstanceIdentifier();
        [PreserveSig] int GetProcessId(out uint id);
    }

    [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioMeterInformation
    {
        void GetPeakValue(out float peak);
    }

    [DllImport("kernel32")] static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("psapi", CharSet = CharSet.Unicode)] static extern uint GetModuleBaseName(
        IntPtr process, IntPtr module, StringBuilder name, int size);

    static LocalPlayer Identify(uint id, LocalPlayer allowed)
    {
        IntPtr handle = OpenProcess(0x0400 | 0x0010, false, id);
        if (handle == IntPtr.Zero) return LocalPlayer.None;
        try
        {
            var name = new StringBuilder(260);
            if (GetModuleBaseName(handle, IntPtr.Zero, name, name.Capacity) == 0) return LocalPlayer.None;
            return MediaProbe.Identify(name.ToString(), false, allowed);
        }
        finally { CloseHandle(handle); }
    }

    static void Release(object obj)
    {
        if (obj != null) Marshal.ReleaseComObject(obj);
    }

    public static LocalPlayer Detect(LocalPlayer allowed)
    {
        LocalPlayer detected = LocalPlayer.None;
        IMMDeviceEnumerator devices = null;
        IMMDevice endpoint = null;
        IAudioSessionManager2 manager = null;
        IAudioSessionEnumerator sessions = null;
        try
        {
            devices = (IMMDeviceEnumerator)new DeviceEnumerator();
            devices.GetDefaultAudioEndpoint(0, 1, out endpoint); // render, multimedia
            Guid id = typeof(IAudioSessionManager2).GUID;
            endpoint.Activate(ref id, 1, IntPtr.Zero, out manager);
            manager.GetSessionEnumerator(out sessions);
            int count;
            sessions.GetCount(out count);
            for (int i = 0; i < Math.Min(count, 128); i++)
            {
                object session = null;
                try
                {
                    sessions.GetSession(i, out session);
                    var control = (IAudioSessionControl2)session;
                    int state;
                    uint pid;
                    control.GetState(out state);
                    if (state != 1 || control.GetProcessId(out pid) != 0 || pid == 0) continue;
                    LocalPlayer player = Identify(pid, allowed & ~detected);
                    if (player == LocalPlayer.None) continue;
                    var meter = (IAudioMeterInformation)session;
                    float first, next;
                    meter.GetPeakValue(out first);
                    if (first <= 0.0001f) continue;
                    Thread.Sleep(80);
                    control.GetState(out state);
                    meter.GetPeakValue(out next);
                    if (state != 1 || !MediaProbe.Sustained(first, next)) continue;
                    detected |= player;
                    if (player == LocalPlayer.Bili || detected == allowed) break;
                }
                catch (Exception) { /* Sessions may disappear during enumeration. */ }
                finally { Release(session); }
            }
        }
        catch (Exception) { /* No usable default endpoint. */ }
        finally { Release(sessions); Release(manager); Release(endpoint); Release(devices); }
        return detected;
    }
}
