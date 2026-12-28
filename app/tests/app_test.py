"""在真正的 Windows 上執行應用程式：音量讀回、還原、畫面、OBS 自動連線與匯入。"""
import json, os, pathlib, subprocess, sys, time, traceback
from playwright.sync_api import sync_playwright
EXE = sys.argv[1]; LOCAL = pathlib.Path(os.environ['LOCALAPPDATA']) / 'obs-live-check'; CFG = pathlib.Path(os.environ['APPDATA']) / 'obs-studio/plugin_config/obs-websocket/config.json'
OUT = pathlib.Path('shots'); OUT.mkdir(exist_ok=True); N = 0; BAD = []
def ok(c, m, info=''):
    global N
    if c: N += 1; print('PASS', m, info)
    else: BAD.append(m); print('FAIL', m, info)
def until(f, t=30):
    end = time.time() + t
    while time.time() < end:
        try:
            v = f()
            if v: return v
        except Exception: pass
        time.sleep(.3)
    return None
def windows():
    import ctypes; u = ctypes.windll.user32; out = []
    def text(h): b = ctypes.create_unicode_buffer(500); u.GetWindowTextW(h, b, 500); return b.value
    P = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def top(h, _):
        if u.IsWindowVisible(h) and text(h):
            kids = []; u.EnumChildWindows(h, P(lambda c, _: kids.append(text(c)) or True), 0); out.append(text(h) + ' :: ' + ' | '.join(k for k in kids if k)[:300])
        return True
    u.EnumWindows(P(top), 0); return out
CAM = r'''(()=>{const md=navigator.mediaDevices,g0=md.getUserMedia.bind(md),e0=md.enumerateDevices.bind(md);
md.enumerateDevices=async()=>[{kind:'videoinput',deviceId:'a',label:'Integrated Camera (04f2:b6d9)'},...(await e0()).filter(d=>d.kind!=='videoinput')];
md.getUserMedia=async c=>{if(!c.video)return g0(c);const v=document.createElement('canvas');v.width=640;v.height=360;const g=v.getContext('2d');let n=0;setInterval(()=>{n++;g.fillStyle='#3c5a3c';g.fillRect(0,0,640,360);g.fillStyle='#eee';g.fillRect(n%600,200,60,60);g.fillRect(50,40,300,90)},50);const s=v.captureStream(20),k=s.getVideoTracks()[0];k.getSettings=()=>({width:1280,height:720,deviceId:'a'});return s}})()'''
def launch():
    env = dict(os.environ, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9333 --autoplay-policy=no-user-gesture-required'); return subprocess.Popen([EXE], env=env)
AUDIO = "Add-Type -TypeDefinition (Get-Content -Raw app/Audio.cs); $A=[LiveCheck.Audio]; "
def ps(code): return subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', AUDIO + code], capture_output=True).stdout.decode('utf-8', 'replace').strip()
SET = "$A::Read($A::DefaultMic(0)) | Where-Object { $_.Kind -ne 'app' } | ForEach-Object { [void]$A::Set($_.Kind, $_.Id, 0.37, $true) }; "
GET = "($A::Read($A::DefaultMic(0)) | Where-Object { $_.Kind -ne 'app' } | ForEach-Object { '{0}={1:N2}/{2}' -f $_.Kind, $_.Volume, $_.Muted }) -join ' '"
if ps('$A::DefaultMic(0)'):
    import zipfile; zipfile.ZipFile('tools/live-check-prep.zip').extractall('prep'); TOOL = 'prep/環境準備/prep.ps1'
    # 網頁版的音量小工具（實際下載的 ZIP），用 Windows 內建的 PowerShell 5.1 執行
    ok(ps(SET + GET) == 'sys=0.37/True mic=0.37/True', '測試前先調成 37% 並靜音')
    r = subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', TOOL, '-Url', 'about:blank'], capture_output=True); v = ps(GET); ok(v == 'sys=0.80/False mic=1.00/False', '音量小工具：系統 80%、麥克風 100%、解除靜音', v); print('INFO 小工具', r.returncode, r.stderr[-300:])
    subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', TOOL, '-Restore'], capture_output=True); v = ps(GET); ok(v == 'sys=0.37/True mic=0.37/True', '音量小工具：還原音量與靜音', v)
with sync_playwright() as pw:
    def attach():
        b = pw.chromium.connect_over_cdp('http://127.0.0.1:9333')
        if b.contexts and b.contexts[0].pages: return b
        b.close()
    proc = launch(); b = until(attach, 60); ok(b, '應用程式開啟，畫面元件可用')
    if not b:
        import urllib.request
        try: print('INFO 除錯埠', urllib.request.urlopen('http://127.0.0.1:9333/json/version', timeout=5).read()[:300])
        except Exception as e: print('INFO 除錯埠', e)
        try: pw.chromium.connect_over_cdp('http://127.0.0.1:9333')
        except Exception as e: print('INFO 連線', str(e)[:600].replace(chr(10), ' / '))
        print('INFO 參數', subprocess.run(['powershell', '-Command', "(Get-CimInstance Win32_Process -Filter \"name='msedgewebview2.exe'\").CommandLine | Select-Object -First 1"], capture_output=True, text=True).stdout[:900])
    if not b: print('INFO 視窗', windows(), '程式仍在', proc.poll()); subprocess.run(['taskkill', '/F', '/IM', 'ObsLiveCheck.exe']); sys.exit(1)
    try:
        p = until(lambda: b.contexts[0].pages[0]); T = lambda i: p.inner_text('#' + i); errs = []; p.on('pageerror', lambda e: errs.append(str(e)))
        ok(until(lambda: p.title() == '直播前檢查台'), '載入內建介面', p.url); ok(p.inner_text('#ver').startswith('2026'), '版本號', p.inner_text('#ver'))
        until(lambda: '正在調整' not in T('prepBox') and '尚未' not in T('prepBox'), 20); print('INFO 準備結果', T('prepBox'), T('n1'))
        host = lambda c, a=None: p.evaluate('([c,a])=>new Promise(r=>{const id=Math.random(),v=chrome.webview,f=e=>{if(e.data.id===id){v.removeEventListener("message",f);r(e.data)}};v.addEventListener("message",f);v.postMessage({id,cmd:c,arg:a})})', [c, a])
        L = host('audio.list'); print('INFO 裝置', json.dumps(L, ensure_ascii=False)); R = L['r']
        if R['mics']:
            ok('系統 80%' in T('prepBox') and '麥克風 100%' in T('prepBox') and p.locator('#prepBox .green').count(), '真實音效裝置：系統 80%、麥克風 100%'); ok(R['backup'], '已記下原本的音量')
            bk = json.loads((LOCAL / 'volume-backup.json').read_text('utf-8-sig')); print('INFO 備份', [(i['Kind'], i['Name'], round(i['Volume'], 2)) for i in bk['items']])
        ok(host('open', 'calc.exe')['err'] and host('open', 'https://evil.example')['err'], '不接受清單以外的程式或網址'); ok(host('run', 'x')['err'], '不接受未知動作')
        p.evaluate(CAM); p.click('[data-go="2"] >> visible=true'); ok(until(lambda: p.evaluate("__S.slots[0].pic=='ok'"), 20) and not p.is_visible('#ask'), '進入畫面頁直接開啟，不詢問權限'); p.click('#skipRest'); p.check('#cams .slot:nth-child(1) .checks input >> nth=0'); p.screenshot(path=str(OUT / 'cams.png'))
        p.click('#p2 [data-go="3"]'); mic = until(lambda: p.is_enabled('#talk'), 15); print('INFO 麥克風', T('micRes'), '|', T('n3'), '|', T('micNow'))
        if R['mics']:
            ok(mic, '真實麥克風可開啟'); p.evaluate("()=>{const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();g.gain.value=.25;o.connect(g).connect(a.destination);o.start();window.__tone=a}"); p.wait_for_timeout(500); p.click('#talk'); ok(until(lambda: p.evaluate("['green','yellow'].includes(__S.mic.level)"), 12), '虛擬音源的聲音由麥克風收到', p.evaluate('__S.mic.text')); p.screenshot(path=str(OUT / 'mic.png'))
        # OBS
        before = CFG.exists(); r = host('obs.prepare'); print('INFO OBS', json.dumps({k: v for k, v in (r['r'] or {}).items() if k != 'password'}), r['err'])
        if r['r'] and r['r']['state'] != 'missing':
            c = json.loads(CFG.read_text('utf-8')); ok(c['server_enabled'] and len(c['server_password']) >= 8 and r['r']['password'] == c['server_password'], 'OBS 連線功能已自動啟用')
            p.evaluate("document.querySelector('#manual').checked=true"); p.click('#goRemap >> visible=true') if p.is_visible('#goRemap') else (p.click('#p3 [data-go="2"]'), p.click('#p2 [data-go="1"]'), p.click('#goRemap'))
            done = until(lambda: '已連線' in T('connMsg') or p.is_visible('#manualConn'), 90); print('INFO 連線', T('connMsg'), T('n5')); ok('OBS' in T('connMsg') and not p.is_visible('#pw'), '自動連上真正的 OBS，不必輸入密碼'); p.screenshot(path=str(OUT / 'obs.png'))
            if '這台 OBS 還沒有' in T('connMsg') or '已連線' in T('connMsg'):
                items = p.evaluate("""async()=>{const o=new Obs(),c=%s;await o.connect(c.server_port,c.server_password);const V=(await o.call('GetVersion')).obsVersion;const r=await o.importAll({w:1920,h:1080,pipCam:'cam1',pipPos:'br',skip:[]},()=>{});const cam=await o.items('攝影機 1','video_device_id'),mic=await o.items('麥克風','device_id');const un=await o.setMic('default',1);const S=(await o.call('GetSceneList')).scenes.map(s=>s.sceneName);const set=(await o.call('GetInputSettings',{inputName:'麥克風'})).inputSettings;o.close();return {V,r:r.name,cam,mic,un,S,set}}""" % json.dumps(c)); print('INFO 匯入', json.dumps(items, ensure_ascii=False))
                ok(len(items['S']) == 6, '真正的 Windows 版 OBS：匯入六個場景', items['V']); ok(items['un'] and items['set'].get('device_id') == 'default' and any(i['itemValue'] == 'default' for i in items['mic']), 'OBS 麥克風跟著 Windows 預設，且未靜音')
        ok(not errs, '沒有程式錯誤', errs[:3])
        if R['mics']:
            host('audio.restore'); L2 = host('audio.list')['r']; ok(not L2['backup'] and [m['isDefault'] for m in L2['mics']] == [m['isDefault'] for m in R['mics']], '還原後沒有殘留紀錄')
            v = ps(GET); ok(v == 'sys=0.37/True mic=0.37/True', '應用程式還原後，音量與靜音恢復原值', v)
    except Exception: traceback.print_exc(); BAD.append('測試中斷'); print('INFO 頁面', p.inner_text('main')[:600].replace(chr(10), ' / '))
    second = launch(); time.sleep(4); print('INFO 第二次開啟仍在', second.poll() is None)
    subprocess.run(['taskkill', '/F', '/IM', 'ObsLiveCheck.exe'], capture_output=True); subprocess.run(['taskkill', '/F', '/IM', 'obs64.exe'], capture_output=True)
print(f'RESULT 通過 {N}，失敗 {len(BAD)} {BAD}'); sys.exit(1 if BAD else 0)
