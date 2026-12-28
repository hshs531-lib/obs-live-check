# 環境準備：系統與各程式音量調成 80%，麥克風調成 100%，解除靜音，並把麥克風設為 Windows 預設，再開啟檢查台。
# 版本 20261228_v4。不連網、不需系統管理員權限；原本的音量與預設麥克風存在本機，可用「還原音量」恢復。
# 設定預設麥克風使用 Windows 未公開的介面；失敗時不影響音量調整，檢查台會顯示手動步驟。
param([switch]$Restore, [switch]$Pick, [string]$Url = '__URL__')
$ErrorActionPreference = 'Stop'
$Target = @{ sys = 0.8; mic = 1.0; app = 0.8 }
$Dir = Join-Path $env:LOCALAPPDATA 'obs-live-check'
$File = Join-Path $Dir 'volume-backup.json'
$Choice = Join-Path $Dir 'microphone.txt'

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
namespace LiveCheck {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DevEnum { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevEnum {
    [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IDevList list);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDev dev);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IDev dev);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDev {
    [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int OpenPropertyStore(int access, out IStore store);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevList {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int Item(int i, out IDev dev);
  }
  [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] class PolicyClient { }
  [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPolicy {
    [PreserveSig] int GetMixFormat(IntPtr a, IntPtr b);
    [PreserveSig] int GetDeviceFormat(IntPtr a, int b, IntPtr c);
    [PreserveSig] int ResetDeviceFormat(IntPtr a);
    [PreserveSig] int SetDeviceFormat(IntPtr a, IntPtr b, IntPtr c);
    [PreserveSig] int GetProcessingPeriod(IntPtr a, int b, IntPtr c, IntPtr d);
    [PreserveSig] int SetProcessingPeriod(IntPtr a, IntPtr b);
    [PreserveSig] int GetShareMode(IntPtr a, IntPtr b);
    [PreserveSig] int SetShareMode(IntPtr a, IntPtr b);
    [PreserveSig] int GetPropertyValue(IntPtr a, int b, IntPtr c, IntPtr d);
    [PreserveSig] int SetPropertyValue(IntPtr a, int b, IntPtr c, IntPtr d);
    [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
  }
  [StructLayout(LayoutKind.Sequential)] struct PKey { public Guid fmt; public int pid; }
  [StructLayout(LayoutKind.Sequential)] struct PVar { public ushort vt; public ushort a; public ushort b; public ushort c; public IntPtr p; public IntPtr q; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IStore {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int GetAt(int i, out PKey k);
    [PreserveSig] int GetValue(ref PKey k, out PVar v);
  }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IEndVol {
    [PreserveSig] int RegisterNotify(IntPtr p);
    [PreserveSig] int UnregisterNotify(IntPtr p);
    [PreserveSig] int GetChannelCount(out int n);
    [PreserveSig] int SetLevel(float db, ref Guid ctx);
    [PreserveSig] int SetScalar(float v, ref Guid ctx);
    [PreserveSig] int GetLevel(out float db);
    [PreserveSig] int GetScalar(out float v);
    [PreserveSig] int SetChLevel(uint ch, float db, ref Guid ctx);
    [PreserveSig] int SetChScalar(uint ch, float v, ref Guid ctx);
    [PreserveSig] int GetChLevel(uint ch, out float db);
    [PreserveSig] int GetChScalar(uint ch, out float v);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
  }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISesMgr {
    [PreserveSig] int GetAudioSessionControl(IntPtr g, int f, out IntPtr o);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr g, int f, out IntPtr o);
    [PreserveSig] int GetSessionEnumerator(out ISesEnum e);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISesEnum {
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s);
  }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISes2 {
    [PreserveSig] int GetState(out int s);
    [PreserveSig] int GetDisplayName(out IntPtr s);
    [PreserveSig] int SetDisplayName(IntPtr s, IntPtr g);
    [PreserveSig] int GetIconPath(out IntPtr s);
    [PreserveSig] int SetIconPath(IntPtr s, IntPtr g);
    [PreserveSig] int GetGroupingParam(out Guid g);
    [PreserveSig] int SetGroupingParam(IntPtr a, IntPtr b);
    [PreserveSig] int RegisterNotify(IntPtr p);
    [PreserveSig] int UnregisterNotify(IntPtr p);
    [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetProcessId(out int pid);
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleVol {
    [PreserveSig] int SetMasterVolume(float v, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float v);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
  }
  public class Item { public string Kind; public string Id; public string Name; public float Volume; public bool Muted; }
  public static class Audio {
    static Guid ctx = Guid.Empty;
    static void Ck(int hr) { if (hr < 0) Marshal.ThrowExceptionForHR(hr); }
    static IDevEnum En() { return (IDevEnum)new DevEnum(); }
    static object Act(IDev d, Type t) { Guid g = t.GUID; object o; Ck(d.Activate(ref g, 23, IntPtr.Zero, out o)); return o; }
    static string NameOf(IDev d) {
      IStore s; Ck(d.OpenPropertyStore(0, out s));
      PKey k = new PKey(); k.fmt = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"); k.pid = 14;
      PVar v; Ck(s.GetValue(ref k, out v));
      return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "";
    }
    static List<IDev> Defaults(int flow) {
      List<IDev> r = new List<IDev>(); List<string> seen = new List<string>();
      foreach (int role in new int[] { 0, 2 }) {
        IDev d; if (En().GetDefaultAudioEndpoint(flow, role, out d) < 0 || d == null) continue;
        string id; Ck(d.GetId(out id)); if (seen.Contains(id)) continue; seen.Add(id); r.Add(d);
      }
      return r;
    }
    static Item EndItem(string kind, IDev d) {
      IEndVol v = (IEndVol)Act(d, typeof(IEndVol)); Item i = new Item(); i.Kind = kind; i.Name = NameOf(d);
      Ck(d.GetId(out i.Id)); Ck(v.GetScalar(out i.Volume)); Ck(v.GetMute(out i.Muted)); return i;
    }
    static List<object> Sessions() {
      List<object> r = new List<object>();
      foreach (IDev d in Defaults(0)) {
        ISesEnum e; Ck(((ISesMgr)Act(d, typeof(ISesMgr))).GetSessionEnumerator(out e)); int n; Ck(e.GetCount(out n));
        for (int i = 0; i < n; i++) { object s; if (e.GetSession(i, out s) >= 0 && s != null) r.Add(s); }
      }
      return r;
    }
    public static Item[] Mics() {
      List<Item> r = new List<Item>(); IDevList l; Ck(En().EnumAudioEndpoints(1, 1, out l)); int n; Ck(l.GetCount(out n));
      for (int i = 0; i < n; i++) { IDev d; if (l.Item(i, out d) >= 0 && d != null) r.Add(EndItem("mic", d)); }
      return r.ToArray();
    }
    /* role：0 一般預設，2 通訊預設 */
    public static string DefaultMic(int role) { IDev d; string id; if (En().GetDefaultAudioEndpoint(1, role, out d) < 0 || d == null) return ""; Ck(d.GetId(out id)); return id; }
    public static bool SetDefaultMic(string id, int role) { return ((IPolicy)new PolicyClient()).SetDefaultEndpoint(id, role) >= 0 && DefaultMic(role) == id; }
    public static Item[] Read(string micId) {
      List<Item> r = new List<Item>();
      foreach (IDev d in Defaults(0)) r.Add(EndItem("sys", d));
      if (!String.IsNullOrEmpty(micId)) { IDev m; if (En().GetDevice(micId, out m) >= 0 && m != null) r.Add(EndItem("mic", m)); }
      foreach (object s in Sessions()) {
        Item i = new Item(); i.Kind = "app"; int pid = 0;
        ((ISes2)s).GetSessionInstanceIdentifier(out i.Id); ((ISes2)s).GetProcessId(out pid);
        try { i.Name = pid == 0 ? "System" : System.Diagnostics.Process.GetProcessById(pid).ProcessName; } catch (Exception) { i.Name = "?"; }
        Ck(((ISimpleVol)s).GetMasterVolume(out i.Volume)); Ck(((ISimpleVol)s).GetMute(out i.Muted)); r.Add(i);
      }
      return r.ToArray();
    }
    public static bool Set(string kind, string id, float vol, bool mute) {
      if (kind == "app") {
        bool hit = false;
        foreach (object s in Sessions()) {
          string x; ((ISes2)s).GetSessionInstanceIdentifier(out x); if (x != id) continue;
          Ck(((ISimpleVol)s).SetMasterVolume(vol, ref ctx)); Ck(((ISimpleVol)s).SetMute(mute, ref ctx)); hit = true;
        }
        return hit;
      }
      IDev d; if (En().GetDevice(id, out d) < 0 || d == null) return false;
      IEndVol v = (IEndVol)Act(d, typeof(IEndVol)); Ck(v.SetScalar(vol, ref ctx)); Ck(v.SetMute(mute, ref ctx)); return true;
    }
  }
}
'@

function Show($items) {
  $label = @{ sys = '系統音量'; mic = '麥克風  '; app = '程式    ' }
  foreach ($i in $items) {
    $m = ''; if ($i.Muted) { $m = '（靜音）' }
    Write-Host ('  {0}  {1,3}%  {2}{3}' -f $label[$i.Kind], [math]::Round($i.Volume * 100), $i.Name, $m)
  }
}

# 挑選麥克風：只有一支就用它；選過的會記住；多支時才詢問
function PickMic {
  $all = @([LiveCheck.Audio]::Mics())
  if (-not $all.Count) { return $null }
  if ($all.Count -eq 1) { return $all[0] }
  if (-not $Pick -and (Test-Path $Choice)) {
    $id = (Get-Content $Choice -Raw -Encoding UTF8).Trim()
    $hit = @($all | Where-Object { $_.Id -eq $id })
    if ($hit.Count) { return $hit[0] }
  }
  $def = [LiveCheck.Audio]::DefaultMic(0); $n = 1
  Write-Host '這台電腦有多支麥克風，請選擇直播要用的：'
  for ($i = 0; $i -lt $all.Count; $i++) {
    $m = ''; if ($all[$i].Id -eq $def) { $m = '（目前的預設）'; $n = $i + 1 }
    Write-Host ('  {0}. {1}{2}' -f ($i + 1), $all[$i].Name, $m)
  }
  while ($true) {
    $x = Read-Host "請輸入號碼，直接按 Enter 使用 $n"
    if ($x -eq '') { break }
    if ($x -match '^\d{1,3}$' -and [int]$x -ge 1 -and [int]$x -le $all.Count) { $n = [int]$x; break }
    Write-Host ('請輸入 1 到 {0} 的號碼。' -f $all.Count)
  }
  return $all[$n - 1]
}

try {
  if ($Restore) {
    if (-not (Test-Path $File)) { Write-Host '沒有可還原的紀錄。'; exit 0 }
    $miss = 0; $old = Get-Content $File -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($i in @($old.items)) {
      if (-not [LiveCheck.Audio]::Set($i.Kind, $i.Id, [float]$i.Volume, [bool]$i.Muted)) { $miss++ }
    }
    foreach ($r in 0, 1, 2) {
      $id = $old.def0; if ($r -eq 2) { $id = $old.def2 }
      if ($id) { try { if (-not [LiveCheck.Audio]::SetDefaultMic($id, $r)) { $miss++ } } catch { $miss++ } }
    }
    Remove-Item $File
    Write-Host '已還原成執行前的音量與預設麥克風：'; Show ([LiveCheck.Audio]::Read([LiveCheck.Audio]::DefaultMic(0)))
    if ($miss) { Write-Host "有 $miss 個項目已關閉、拔除或無法設定，沒有還原。" -ForegroundColor Yellow }
    exit 0
  }

  New-Item -ItemType Directory -Force $Dir | Out-Null
  $micItem = PickMic; $micId = ''
  if ($micItem) { $micId = $micItem.Id; Set-Content $Choice $micId -Encoding UTF8 } else { Write-Host '找不到麥克風，請先接上再執行一次。' -ForegroundColor Yellow }
  $before = @([LiveCheck.Audio]::Read($micId))
  Write-Host '目前的音量：'; Show $before
  # 連按兩次時保留最早的紀錄；超過 12 小時的舊紀錄才覆蓋。換了麥克風時，補記那一支原本的音量
  if (-not (Test-Path $File) -or (Get-Item $File).LastWriteTime -lt (Get-Date).AddHours(-12)) {
    @{ items = @($before); def0 = [LiveCheck.Audio]::DefaultMic(0); def2 = [LiveCheck.Audio]::DefaultMic(2) } | ConvertTo-Json -Depth 4 | Set-Content $File -Encoding UTF8
  } else {
    $old = Get-Content $File -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($micId -and -not @($old.items | Where-Object { $_.Id -eq $micId }).Count) {
      $old.items = @($old.items) + @($before | Where-Object { $_.Kind -eq 'mic' }); $old | ConvertTo-Json -Depth 4 | Set-Content $File -Encoding UTF8
    }
  }
  $isDef = 0
  if ($micId) {
    try { $ok = $true; foreach ($r in 0, 1, 2) { if (-not [LiveCheck.Audio]::SetDefaultMic($micId, $r)) { $ok = $false } }; if ($ok) { $isDef = 1 } } catch { $isDef = 0 }
    if (-not $isDef) { Write-Host '無法自動設為預設麥克風，請依檢查台的手動步驟設定。' -ForegroundColor Yellow }
  }
  foreach ($i in $before) { [void][LiveCheck.Audio]::Set($i.Kind, $i.Id, [float]$Target[$i.Kind], $false) }

  $after = @([LiveCheck.Audio]::Read($micId))
  Write-Host ''; Write-Host '調整後（重新讀取）：'; Show $after
  if ($isDef) { Write-Host ('  已設為 Windows 預設麥克風：' + $micItem.Name) }
  function Low($k) {
    $x = @($after | Where-Object { $_.Kind -eq $k })
    if (-not $x.Count) { return -1 }
    if (@($x | Where-Object { $_.Muted }).Count) { return 0 }
    $far = $x | Sort-Object { [math]::Abs($_.Volume - $Target[$k]) } -Descending | Select-Object -First 1
    return [int][math]::Round($far.Volume * 100)
  }
  $name = ''; if ($micItem) { $name = $micItem.Name }
  $n = @($after | Where-Object { $_.Kind -eq 'app' }).Count
  $t = [int64]([DateTime]::UtcNow - [DateTime]'1970-01-01').TotalSeconds
  $hash = 'prep=1&sys={0}&mic={1}&apps={2}&n={3}&t={4}&def={5}&m={6}' -f (Low 'sys'), (Low 'mic'), (Low 'app'), $n, $t, $isDef, [uri]::EscapeDataString($name)
  Write-Host ''; Write-Host '要改用別支麥克風時，請執行「更換麥克風.bat」。'; Write-Host '正在開啟檢查台網頁…'
  Start-Process ($Url + '#' + $hash)
} catch {
  Write-Host ''; Write-Host ('無法完成：' + $_.Exception.Message) -ForegroundColor Red
  Write-Host '請依檢查台網頁的「手動調整」步驟處理。'
  exit 1
}
