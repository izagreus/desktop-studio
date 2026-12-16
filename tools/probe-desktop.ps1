<#
  Desktop Studio - READ-ONLY Explorer desktop probe.

  Uses only documented Shell APIs:
    IShellWindows::FindWindowSW(CSIDL_DESKTOP, SWC_DESKTOP) -> IServiceProvider
    -> QueryService(SID_STopLevelBrowser, IShellBrowser) -> QueryActiveShellView
    -> IFolderView2 (Items, GetItemPosition, GetSpacing, GetAutoArrange,
       GetCurrentFolderFlags, GetViewModeAndIconSize) + IShellItem names/attributes.
  Plus EnumDisplayMonitors / GetDpiForMonitor for monitor geometry.

  It never calls SelectAndPositionItems, SetCurrentFolderFlags or any other
  setter, and never touches files. Output: JSON on stdout (or -OutFile).
#>
param([string]$OutFile)

$ErrorActionPreference = 'Stop'

$src = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace DesktopStudioProbe {

[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct MONITORINFOEX { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice; }

[ComImport, Guid("85CB6900-4D95-11CF-960C-0080C7F4EE85"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
public interface IShellWindows {
  int Count { get; }
  [return: MarshalAs(UnmanagedType.IDispatch)] object Item(object index);
  [return: MarshalAs(UnmanagedType.IUnknown)] object _NewEnum();
  void Register(); void RegisterPending(); void Revoke(int cookie);
  void OnNavigate(int cookie, ref object loc); void OnActivated(int cookie, bool active);
  [return: MarshalAs(UnmanagedType.IDispatch)]
  object FindWindowSW(ref object pvarLoc, ref object pvarLocRoot, int swClass, out int phwnd, int swfwOptions);
}

[ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IServiceProvider {
  [PreserveSig] int QueryService(ref Guid service, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object obj);
}

[ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellBrowser {
  void GetWindow(out IntPtr hwnd); void ContextSensitiveHelp(bool f);
  void _InsertMenusSB(); void _SetMenuSB(); void _RemoveMenusSB(); void _SetStatusTextSB();
  void _EnableModelessSB(); void _TranslateAcceleratorSB(); void _BrowseObject();
  void _GetViewStateStream(); void _GetControlWindow(); void _SendControlMsg();
  [return: MarshalAs(UnmanagedType.IUnknown)] object QueryActiveShellView();
}

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellItem {
  void _BindToHandler(); void _GetParent();
  [PreserveSig] int GetDisplayName(uint sigdn, out IntPtr name);
  [PreserveSig] int GetAttributes(uint mask, out uint attribs);
  void _Compare();
}

[ComImport, Guid("1AF3A467-214F-4298-908E-06B03E0B39F9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFolderView2 {
  // IFolderView
  void GetCurrentViewMode(out uint mode);
  void _SetCurrentViewMode();
  void _GetFolder();
  void Item(int index, out IntPtr pidl);
  void ItemCount(uint flags, out int count);
  void _Items();
  void _GetSelectionMarkedItem();
  void _GetFocusedItem();
  void GetItemPosition(IntPtr pidl, out POINT pt);
  void GetSpacing(out POINT pt);
  void GetDefaultSpacing(out POINT pt);
  [PreserveSig] int GetAutoArrange();
  void _SelectItem();
  void _SelectAndPositionItems();   // the future write path - deliberately not callable here
  // IFolderView2
  void _SetGroupBy(); void _GetGroupBy(); void _SetViewProperty(); void _GetViewProperty();
  void _SetTileViewProperties(); void _SetExtendedTileViewProperties(); void _SetText();
  void _SetCurrentFolderFlags();
  void GetCurrentFolderFlags(out uint flags);
  void _GetSortColumnCount(); void _SetSortColumns(); void _GetSortColumns();
  void GetItem(int index, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object item);
  void _GetVisibleItem(); void _GetSelectedItem(); void _GetSelection(); void _GetSelectionState();
  void _InvokeVerbOnSelection(); void _SetViewModeAndIconSize();
  void GetViewModeAndIconSize(out int mode, out int iconSize);
}

public static class Probe {
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
  [DllImport("user32.dll")] static extern uint GetDpiForSystem();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] static extern uint GetSystemDpiForProcess(IntPtr process);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  // Explorer's system dpi (GetSpacing is expressed for it), not this probe's.
  static uint ExplorerSystemDpi(IntPtr viewHwnd) {
    uint pid; GetWindowThreadProcessId(viewHwnd, out pid);
    IntPtr h = pid == 0 ? IntPtr.Zero : OpenProcess(0x1000 /* QUERY_LIMITED_INFORMATION */, false, pid);
    uint d = h == IntPtr.Zero ? 0 : GetSystemDpiForProcess(h);
    if (h != IntPtr.Zero) CloseHandle(h);
    return d > 0 ? d : GetDpiForSystem();
  }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  delegate bool MonitorEnumProc(IntPtr hMon, IntPtr hdc, ref RECT r, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc cb, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr hMon, ref MONITORINFOEX mi);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr hMon, int type, out uint x, out uint y);
  [DllImport("ole32.dll")] static extern void CoTaskMemFree(IntPtr p);

  const uint SIGDN_NORMALDISPLAY = 0x00000000;
  const uint SIGDN_DESKTOPABSOLUTEPARSING = 0x80028000;
  const uint SFGAO_LINK = 0x00010000, SFGAO_FOLDER = 0x20000000, SFGAO_FILESYSTEM = 0x40000000,
             SFGAO_HIDDEN = 0x00080000, SFGAO_STREAM = 0x00400000;

  static string Esc(string s) {
    if (s == null) return "null";
    var sb = new StringBuilder("\"");
    foreach (var c in s) {
      if (c == '"' || c == '\\') { sb.Append('\\').Append(c); }
      else if (c < 0x20) { sb.AppendFormat("\\u{0:x4}", (int)c); }
      else sb.Append(c);
    }
    return sb.Append('"').ToString();
  }

  static string Name(IShellItem si, uint sigdn) {
    IntPtr p; if (si.GetDisplayName(sigdn, out p) != 0) return null;
    var s = Marshal.PtrToStringUni(p); CoTaskMemFree(p); return s;
  }

  public static string Run() {
    // Per-monitor-v2 for this thread so monitor rects are physical pixels like Explorer's.
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var sb = new StringBuilder("{");

    var monitors = new List<string>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr h, IntPtr dc, ref RECT r, IntPtr d) => {
      var mi = new MONITORINFOEX(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
      GetMonitorInfo(h, ref mi); uint dx, dy; GetDpiForMonitor(h, 0, out dx, out dy);
      monitors.Add(string.Format("{{\"device\":{0},\"primary\":{1},\"bounds\":{{\"x\":{2},\"y\":{3},\"w\":{4},\"h\":{5}}},\"work\":{{\"x\":{6},\"y\":{7},\"w\":{8},\"h\":{9}}},\"dpi\":{10}}}",
        Esc(mi.szDevice), (mi.dwFlags & 1) == 1 ? "true" : "false",
        mi.rcMonitor.Left, mi.rcMonitor.Top, mi.rcMonitor.Right - mi.rcMonitor.Left, mi.rcMonitor.Bottom - mi.rcMonitor.Top,
        mi.rcWork.Left, mi.rcWork.Top, mi.rcWork.Right - mi.rcWork.Left, mi.rcWork.Bottom - mi.rcWork.Top, dx));
      return true;
    }, IntPtr.Zero);
    sb.AppendFormat("\"monitors\":[{0}],", string.Join(",", monitors));
    sb.AppendFormat("\"virtualScreen\":{{\"x\":{0},\"y\":{1},\"w\":{2},\"h\":{3}}},",
      GetSystemMetrics(76), GetSystemMetrics(77), GetSystemMetrics(78), GetSystemMetrics(79));

    var shellWindows = (IShellWindows)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39")));
    object loc = 0 /* CSIDL_DESKTOP */; object root = null; int hwnd;
    var disp = shellWindows.FindWindowSW(ref loc, ref root, 8 /* SWC_DESKTOP */, out hwnd, 1 /* SWFO_NEEDDISPATCH */);
    var sp = (IServiceProvider)disp;
    Guid sid = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837"), iidBrowser = typeof(IShellBrowser).GUID;
    object browserObj; Marshal.ThrowExceptionForHR(sp.QueryService(ref sid, ref iidBrowser, out browserObj));
    var view = ((IShellBrowser)browserObj).QueryActiveShellView();
    var fv = (IFolderView2)view;
    IntPtr viewHwnd; ((IShellBrowser)browserObj).GetWindow(out viewHwnd);
    RECT wr; GetWindowRect(viewHwnd, out wr);

    uint mode, flags; int vm, iconSize; POINT spacing, defSpacing;
    fv.GetCurrentViewMode(out mode); fv.GetCurrentFolderFlags(out flags);
    fv.GetViewModeAndIconSize(out vm, out iconSize); fv.GetSpacing(out spacing); fv.GetDefaultSpacing(out defSpacing);
    bool autoArrange = fv.GetAutoArrange() == 0;
    sb.AppendFormat("\"view\":{{\"hwnd\":{0},\"windowRect\":{{\"x\":{1},\"y\":{2},\"w\":{3},\"h\":{4}}},\"viewMode\":{5},\"iconSize\":{6},\"spacing\":{{\"x\":{7},\"y\":{8}}},\"defaultSpacing\":{{\"x\":{9},\"y\":{10}}},\"autoArrange\":{11},\"snapToGrid\":{12},\"folderFlags\":{13},\"systemDpi\":{14}}},",
      hwnd, wr.Left, wr.Top, wr.Right - wr.Left, wr.Bottom - wr.Top, mode, iconSize, spacing.X, spacing.Y, defSpacing.X, defSpacing.Y,
      autoArrange ? "true" : "false", (flags & 0x4) != 0 ? "true" : "false", flags, ExplorerSystemDpi(viewHwnd));

    int count; fv.ItemCount(2 /* SVGIO_ALLVIEW */, out count);
    var items = new List<string>();
    Guid iidItem = typeof(IShellItem).GUID;
    for (int i = 0; i < count; i++) {
      IntPtr pidl; fv.Item(i, out pidl);
      POINT pt; fv.GetItemPosition(pidl, out pt); CoTaskMemFree(pidl);
      object o; fv.GetItem(i, ref iidItem, out o); var si = (IShellItem)o;
      uint attrs; si.GetAttributes(SFGAO_LINK | SFGAO_FOLDER | SFGAO_FILESYSTEM | SFGAO_HIDDEN | SFGAO_STREAM, out attrs);
      items.Add(string.Format("{{\"index\":{0},\"name\":{1},\"parsingPath\":{2},\"attributes\":{3},\"position\":{{\"x\":{4},\"y\":{5}}}}}",
        i, Esc(Name(si, SIGDN_NORMALDISPLAY)), Esc(Name(si, SIGDN_DESKTOPABSOLUTEPARSING)), attrs, pt.X, pt.Y));
      Marshal.ReleaseComObject(si);
    }
    sb.AppendFormat("\"items\":[{0}],\"capturedAt\":{1}}}", string.Join(",", items), Esc(DateTime.UtcNow.ToString("o")));
    return sb.ToString();
  }
}
}
'@

Add-Type -TypeDefinition $src -Language CSharp
$json = [DesktopStudioProbe.Probe]::Run()
if ($OutFile) { [IO.File]::WriteAllText($OutFile, $json, [Text.UTF8Encoding]::new($false)); "Wrote $OutFile" } else { $json }
