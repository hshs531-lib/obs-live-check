/* 直播前檢查台 Windows 應用程式。介面沿用網頁，音量、OBS 與開啟軟體由這裡處理。 */
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace LiveCheck {
  static class Program {
    public static Stream Res(string name) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(name); }
    public static byte[] Bytes(string name) { using (var s = Res(name)) { if (s == null) return null; var m = new MemoryStream(); s.CopyTo(m); return m.ToArray(); } }
    [STAThread]
    static void Main() {
      AppDomain.CurrentDomain.AssemblyResolve += (o, e) => { var b = Bytes("lib/" + new AssemblyName(e.Name).Name + ".dll"); return b == null ? null : Assembly.Load(b); };
      bool first; using (new Mutex(true, "Local\\obs-live-check", out first)) {
        if (!first) { MessageBox.Show("直播前檢查台已經開啟，請看工作列。", "直播前檢查台"); return; }
        Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); Run();
      }
    }
    static void Run() { Application.Run(new MainForm()); }
  }

  class MainForm : Form {
    const string Origin = "https://obs-live-check.example/";
    static readonly Dictionary<string, string> Types = new Dictionary<string, string> { { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".css", "text/css; charset=utf-8" } };
    /* 只能開啟這些項目，網頁不能指定任意程式或網址 */
    static readonly Dictionary<string, string> Links = new Dictionary<string, string> {
      { "sound", "ms-settings:sound" }, { "mixer", "ms-settings:apps-volume" }, { "allsound", "ms-settings:sound-devices" }, { "micPrivacy", "ms-settings:privacy-microphone" }, { "camPrivacy", "ms-settings:privacy-webcam" },
      { "youtube", "https://studio.youtube.com/" }, { "obsDownload", "https://obsproject.com/download" }, { "webview2", "https://developer.microsoft.com/microsoft-edge/webview2/" }, { "teams", "msteams://" }, { "zoom", "zoommtg://" } };
    readonly Microsoft.Web.WebView2.WinForms.WebView2 web = new Microsoft.Web.WebView2.WinForms.WebView2 { Dock = DockStyle.Fill };

    public MainForm() {
      Text = "直播前檢查台"; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); BackColor = Color.FromArgb(0xF4, 0xF1, 0xEC); AutoScaleMode = AutoScaleMode.Dpi;
      var a = Screen.PrimaryScreen.WorkingArea; Size = new Size(Math.Min(1280, a.Width), Math.Min(900, a.Height)); MinimumSize = new Size(480, 480); StartPosition = FormStartPosition.CenterScreen;
      Controls.Add(web); Load += async (o, e) => await Init(); FormClosing += Closing_;
    }
    async Task Init() {
      try {
        string lib = Path.Combine(AudioService.Dir, "lib"), dll = Path.Combine(lib, "WebView2Loader.dll"); Directory.CreateDirectory(lib); var b = Program.Bytes("lib/WebView2Loader.dll");
        if (!File.Exists(dll) || !File.ReadAllBytes(dll).SequenceEqual(b)) File.WriteAllBytes(dll, b);
        Microsoft.Web.WebView2.Core.CoreWebView2Environment.SetLoaderDllFolderPath(lib);
        var env = await Microsoft.Web.WebView2.Core.CoreWebView2Environment.CreateAsync(null, Path.Combine(AudioService.Dir, "web"));
        await web.EnsureCoreWebView2Async(env);
      } catch (Microsoft.Web.WebView2.Core.WebView2RuntimeNotFoundException) {
        if (MessageBox.Show("這台電腦缺少微軟的 WebView2 元件，要開啟微軟的下載頁嗎？\n安裝後再開啟本程式即可。", Text, MessageBoxButtons.YesNo) == DialogResult.Yes) Open("webview2");
        Close(); return;
      } catch (Exception e) { MessageBox.Show("無法開啟畫面：" + e.Message, Text); Close(); return; }
      var c = web.CoreWebView2; var s = c.Settings; s.AreDevToolsEnabled = false; s.AreDefaultContextMenusEnabled = false; s.IsPasswordAutosaveEnabled = false; s.IsGeneralAutofillEnabled = false; s.IsStatusBarEnabled = false;
      c.AddWebResourceRequestedFilter(Origin + "*", Microsoft.Web.WebView2.Core.CoreWebView2WebResourceContext.All);
      c.WebResourceRequested += (o, e) => {
        string p = new Uri(e.Request.Uri).AbsolutePath.TrimStart('/'); if (p == "") p = "index.html"; var data = Program.Bytes("web/" + p); string type;
        e.Response = data != null && Types.TryGetValue(Path.GetExtension(p), out type) ? c.Environment.CreateWebResourceResponse(new MemoryStream(data), 200, "OK", "Content-Type: " + type + "\nCache-Control: no-store") : c.Environment.CreateWebResourceResponse(null, 404, "Not Found", "");
      };
      c.NavigationStarting += (o, e) => { if (!e.Uri.StartsWith(Origin)) e.Cancel = true; };
      c.NewWindowRequested += (o, e) => { e.Handled = true; var hit = Links.FirstOrDefault(l => l.Value == e.Uri); if (hit.Key != null) Open(hit.Key); };
      c.PermissionRequested += (o, e) => {
        /* 只有自己的畫面能使用攝影機、麥克風與本機連線，其他一律拒絕 */
        string k = e.PermissionKind.ToString(); bool ok = e.Uri.StartsWith(Origin) && (k == "Camera" || k == "Microphone" || k == "LocalNetworkAccess" || k == "LocalNetwork" || k == "LoopbackNetwork" || k == "UnknownPermission");
        e.State = ok ? Microsoft.Web.WebView2.Core.CoreWebView2PermissionState.Allow : Microsoft.Web.WebView2.Core.CoreWebView2PermissionState.Deny;
      };
      c.WebMessageReceived += async (o, e) => { if (e.Source.StartsWith(Origin)) await OnMessage(e.WebMessageAsJson); };
      c.ProcessFailed += (o, e) => { if (e.ProcessFailedKind == Microsoft.Web.WebView2.Core.CoreWebView2ProcessFailedKind.BrowserProcessExited) { MessageBox.Show("畫面元件異常結束，請重新開啟程式。", Text); Close(); } };
      c.Navigate(Origin);
    }
    async Task OnMessage(string json) {
      var js = new JavaScriptSerializer(); var m = js.Deserialize<Dictionary<string, object>>(json); object id = m["id"]; string arg = m.ContainsKey("arg") ? m["arg"] as string : null; object r = null; string err = null;
      try {
        switch (m["cmd"] as string) {
          case "audio.list": r = AudioService.List(); break;
          case "audio.prepare": r = AudioService.Prepare(arg); break;
          case "audio.restore": r = new { miss = AudioService.Restore() }; break;
          case "obs.prepare": r = await Task.Run(() => ObsService.Prepare()); break;
          case "obs.restart": r = await Task.Run(() => ObsService.Restart()); break;
          case "open": Open(arg); r = true; break;
          default: throw new Exception("不支援的動作");
        }
      } catch (Exception e) { err = e.Message; }
      if (web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsJson(js.Serialize(new { id, r, err }));
    }
    static void Open(string what) {
      string url; if (what == null || !Links.TryGetValue(what, out url)) throw new Exception("不支援的項目");
      if (what == "zoom") {
        var exe = new[] { Environment.SpecialFolder.ApplicationData, Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 }.Select(f => Path.Combine(Environment.GetFolderPath(f), "Zoom", "bin", "Zoom.exe")).FirstOrDefault(File.Exists); if (exe != null) url = exe;
      }
      try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch (Exception) { throw new Exception(what == "zoom" ? "這台電腦找不到 Zoom，請先安裝。" : what == "teams" ? "這台電腦找不到 Teams，請先安裝。" : "無法開啟，請從開始功能表開啟。"); }
    }
    void Closing_(object o, FormClosingEventArgs e) {
      if (e.CloseReason != CloseReason.UserClosing || !AudioService.HasBackup) return;
      var a = MessageBox.Show("要還原成原本的音量和預設麥克風嗎？\n\n會議、錄影或直播還在進行時，請選「否」；之後再開啟本程式也能還原。", Text, MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
      if (a == DialogResult.Cancel) e.Cancel = true;
      else if (a == DialogResult.Yes) { int miss = AudioService.Restore(); if (miss > 0) MessageBox.Show("有 " + miss + " 個項目已關閉或拔除，沒有還原。", Text); }
    }
  }
}
