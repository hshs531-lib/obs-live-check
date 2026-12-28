"""Store 安裝套件：安裝後實際執行，確認寫入 OBS 設定、開啟 OBS 與音量還原不受套件限制。"""
import json, os, pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
AUMID = sys.argv[1]; CFG = pathlib.Path(os.environ['APPDATA']) / 'obs-studio/plugin_config/obs-websocket/config.json'; N = 0; BAD = []
def ok(c, m, i=''):
    global N
    if c: N += 1; print('PASS', m, i)
    else: BAD.append(m); print('FAIL', m, i)
def ps(c): return subprocess.run(['powershell', '-NoProfile', '-Command', c], capture_output=True).stdout.decode('utf-8', 'replace').strip()
def kill(n): subprocess.run(['taskkill', '/F', '/IM', n], capture_output=True); time.sleep(3)
def close_obs(): # 正常關閉；仍在就強制結束，並清掉「上次未正常關閉」的標記，避免下次開啟時跳出詢問
    subprocess.run(['taskkill', '/IM', 'obs64.exe'], capture_output=True)
    for _ in range(20):
        if not ps('(Get-Process obs64 -ErrorAction SilentlyContinue).Id'): break
        time.sleep(.5)
    kill('obs64.exe'); import shutil; shutil.rmtree(CFG.parents[2] / '.sentinel', ignore_errors=True)
def titles(): return ps("Add-Type 'using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;public class W{delegate bool P(IntPtr h,IntPtr l);[DllImport(\"user32.dll\")]static extern bool EnumWindows(P p,IntPtr l);[DllImport(\"user32.dll\")]static extern bool IsWindowVisible(IntPtr h);[DllImport(\"user32.dll\",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder s,int n);public static string All(){var r=new List<string>();EnumWindows((h,l)=>{var s=new StringBuilder(200);if(IsWindowVisible(h)&&GetWindowText(h,s,200)>0)r.Add(s.ToString());return true;},IntPtr.Zero);return string.Join(\" | \",r);}}'; [W]::All()")
def real(): # 由套件外的程式讀取，看到的才是 OBS 會讀到的內容
    try: return json.loads(CFG.read_text('utf-8'))
    except Exception as e: return {'err': str(e)[:80]}
def attach(pw):
    for _ in range(60):
        try:
            b = pw.chromium.connect_over_cdp('http://127.0.0.1:9333')
            if b.contexts and b.contexts[0].pages: return b
            b.close()
        except Exception: pass
        time.sleep(1)
def host(p, c, a=None): return p.evaluate('([c,a])=>new Promise(r=>{const id=Math.random(),v=chrome.webview,f=e=>{if(e.data.id===id){v.removeEventListener("message",f);r(e.data)}};v.addEventListener("message",f);v.postMessage({id,cmd:c,arg:a})})', [c, a])
def case(pw, title, setup):
    kill('ObsLiveCheck.exe'); close_obs(); setup(); print('INFO', title, '之前', {k: v for k, v in real().items() if k != 'server_password'})
    subprocess.run(['explorer.exe', 'shell:AppsFolder\\' + AUMID]); b = attach(pw); ok(b, title + '：安裝後可以開啟')
    if not b: return
    p = b.contexts[0].pages[0]; p.wait_for_timeout(4000); print('INFO', p.inner_text('#prepBox')); ok('系統 80%' in p.inner_text('#prepBox') and '麥克風 100%' in p.inner_text('#prepBox'), title + '：可調整音量')
    r = host(p, 'obs.prepare'); print('INFO', {k: v for k, v in (r['r'] or {}).items() if k != 'password'}, r['err']); time.sleep(12); c = real(); print('INFO', title, '之後', {k: v for k, v in c.items() if k != 'server_password'})
    ok(c.get('server_enabled') is True, title + '：真正的 OBS 設定已啟用連線'); ok(r['r'] and c.get('server_password') == r['r'].get('password'), title + '：密碼一致')
    for _ in range(12):
        v = p.evaluate("async a=>{try{const o=new Obs();await o.connect(a[0],a[1]);const v=(await o.call('GetVersion')).obsVersion;o.close();return v}catch(e){return 'ERR '+e.message}}", [r['r'].get('port', 4455), r['r'].get('password', '')]) if r['r'] else 'ERR'
        if not v.startswith('ERR'): break
        time.sleep(3)
    ok(not v.startswith('ERR'), title + '：連上 OBS', v); print('INFO 視窗', titles())
    print('INFO obs 身分', ps("Get-Process obs64 | ForEach-Object { $_.Path }")); host(p, 'audio.restore'); ok(not host(p, 'audio.list')['r']['backup'], title + '：可還原音量')
def off():
    c = real(); c.update(server_enabled=False); CFG.write_text(json.dumps(c), 'utf-8')
def none():
    if CFG.exists(): CFG.unlink()
    for b in CFG.parent.glob('*'): b.unlink()
with sync_playwright() as pw: case(pw, 'OBS 用過但沒開連線', off); case(pw, 'OBS 第一次使用', none)
kill('ObsLiveCheck.exe'); kill('obs64.exe'); print(f'RESULT 安裝套件通過 {N}，失敗 {len(BAD)} {BAD}'); sys.exit(1 if BAD else 0)
