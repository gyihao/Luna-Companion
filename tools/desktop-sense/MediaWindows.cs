// SPDX-License-Identifier: MPL-2.0
using System;

static class MediaWindows
{
    // .NET Framework projects this public Windows Runtime type on demand.
    // No SDK or winmd build dependency, including on systems without SMTC.
    [MTAThread]
    static int Main()
    {
        return MediaProtocol.Run(() => Type.GetType(
            "Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime",
            true), PlayerOutput.Detect);
    }
}
