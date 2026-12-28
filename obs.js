/** 版本紀錄 直播前檢查台 
 * 版本：20261228_v5
 *
 * ── 近 5 版更新概要 ──
 * 20261228_v5（2026-12-28）
 *   ・新增 Microsoft Store 用的安裝套件，已在 Windows 實際安裝測試
 *   ・改寫 Windows 封鎖程式時的處理方式，優先引導手動調整
 *   ・新增隱私權說明頁
 * 20261228_v4（2026-12-28）
 *   ・新增免安裝的 Windows 應用程式，開啟後自動調整音量
 *   ・多支麥克風時倒數 5 秒，沒有動作用預設，改選則設為預設
 *   ・應用程式自動開啟 OBS、啟用連線功能並登入，不必輸入密碼
 *   ・OBS 麥克風跟著 Windows 預設；測試後預設改變時要求重測
 *   ・麥克風被停用、沒有安裝 OBS 或 Zoom 時直接說明
 * 20261228_v3（2026-12-28）
 *   ・麥克風預設 100%，並設為 Windows 預設麥克風；系統與程式維持 80%
 *   ・只用一個鏡頭開 Zoom 或 Teams 時不需要 OBS，第一次照圖設定，之後不再顯示
 *   ・錄影、試錄 10 秒、YouTube 串流按鈕，開播前要再確認
 *   ・OBS 連線步驟補上套用，15 秒未偵測到時列出排除方法
 *   ・修正重新開啟鏡頭後沿用舊判讀結果
 * 20261228_v2（2026-12-28）
 *   ・進入畫面、聲音、匯入頁時自動開啟鏡頭與麥克風、偵測 OBS
 *   ・已允許就不再詢問；第一次可選允許或這次不用，下次再提醒
 *   ・被封鎖、被占用、Windows 權限關閉時顯示原因與步驟，解除後自動再試
 *   ・新增使用這台電腦的前鏡頭、其餘都不使用按鈕
 * 20261228_v1（2026-12-28）
 *   ・四路畫面與麥克風獨立測試，紅黃綠燈總檢查
 *   ・環境準備小工具：系統、麥克風、各程式音量 80% 並解除靜音，可還原
 *   ・一鍵匯入 OBS：單機全畫面、筆電＋講者、四分割，原有設定不變
 *   ・換 USB 孔後重新對應裝置，場景與版面不變
 *   ・下載可匯入 OBS 的設定檔，不含串流金鑰
 */
/* 與 OBS 連線（obs-websocket 5）及匯入、重新對應動作。密碼只在連線時使用，不儲存。 */
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' ? require('./core.js') : root.Core;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function sha(s) { const h = new Uint8Array(await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); return btoa(String.fromCharCode(...h)); }

  class Obs {
    /* 只看 OBS 有沒有回應，不登入 */
    static probe(port) {
      return new Promise(ok => {
        let ws; const end = v => { clearTimeout(t); ok(v); try { ws.close(); } catch (e) { /* 已關閉 */ } }, t = setTimeout(() => end(false), 20000);
        try { ws = new WebSocket('ws://127.0.0.1:' + port); } catch (e) { return end(false); }
        ws.onmessage = () => end(true); ws.onclose = () => end(false);
      });
    }
    constructor() { this.pend = new Map(); this.n = 0; this.on = {}; this.ready = false; }
    connect(port, pw) {
      return new Promise((ok, no) => {
        let done = false; const fail = (code, msg) => { if (!done) { done = true; clearTimeout(t); no(Object.assign(new Error(msg), { code })); } };
        const t = setTimeout(() => { fail('timeout', '連線逾時。請確認 OBS 已開啟，並允許瀏覽器連到本機程式。'); this.close(); }, 30000);
        let ws; try { ws = this.ws = new WebSocket('ws://127.0.0.1:' + port); } catch (e) { return fail('blocked', '瀏覽器擋下了連線。請改用 Chrome 或 Edge。'); }
        ws.onmessage = async ev => {
          const m = JSON.parse(ev.data), d = m.d;
          if (m.op === 0) {
            const id = { rpcVersion: 1, eventSubscriptions: 2047 | 1 << 16 };
            if (d.authentication) { if (!pw) { fail('auth', 'OBS 要求密碼，請輸入 WebSocket 伺服器密碼。'); return ws.close(); } id.authentication = await sha(await sha(pw + d.authentication.salt) + d.authentication.challenge); }
            ws.send(JSON.stringify({ op: 1, d: id }));
          } else if (m.op === 2) { done = true; clearTimeout(t); this.ready = true; ok(); }
          else if (m.op === 5) { const f = this.on[d.eventType]; if (f) f(d.eventData); }
          else if (m.op === 7) {
            const p = this.pend.get(d.requestId); if (!p) return; this.pend.delete(d.requestId); clearTimeout(p.t);
            d.requestStatus.result ? p.ok(d.responseData || {}) : p.no(Object.assign(new Error(`OBS 無法執行 ${d.requestType}（${d.requestStatus.comment || d.requestStatus.code}）`), { code: d.requestStatus.code }));
          }
        };
        ws.onclose = e => {
          fail(e.code === 4009 ? 'auth' : 'closed', e.code === 4009 ? '密碼不正確。請在 OBS 的 WebSocket 伺服器設定按「顯示連線資訊」重新複製。' : '連不到 OBS。請確認 OBS 已開啟、已啟用 WebSocket 伺服器，而且連接埠相同。');
          const was = this.ready; this.ready = false;
          for (const p of this.pend.values()) { clearTimeout(p.t); p.no(new Error('與 OBS 的連線中斷')); } this.pend.clear();
          if (was && this.on.close) this.on.close();
        };
      });
    }
    close() { if (this.ws) this.ws.close(); }
    call(type, data, ms) {
      return new Promise((ok, no) => {
        if (!this.ready) return no(new Error('尚未連線到 OBS'));
        const id = String(++this.n), t = setTimeout(() => { this.pend.delete(id); no(new Error('OBS 沒有回應：' + type)); }, ms || 20000);
        this.pend.set(id, { ok, no, t }); this.ws.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: id, requestData: data || {} } }));
      });
    }
    async busy() {
      const a = [];
      if ((await this.call('GetStreamStatus')).outputActive) a.push('直播');
      if ((await this.call('GetRecordStatus')).outputActive) a.push('錄影');
      try { if ((await this.call('GetVirtualCamStatus')).outputActive) a.push('虛擬攝影機'); } catch (e) { /* 未安裝虛擬攝影機 */ }
      return a;
    }
    async guard() { const b = await this.busy(); if (b.length) throw new Error(`OBS 正在使用「${b.join('、')}」。請先停止，再變更設定。`); }
    async names() { return (await this.call('GetInputList')).inputs.map(i => i.inputName); }
    async items(input, prop) { return C.usable((await this.call('GetInputPropertiesListPropertyItems', { inputName: input, propertyName: prop })).propertyItems); }
    async shot(name, w) { try { return (await this.call('GetSourceScreenshot', { sourceName: name, imageFormat: 'jpg', imageWidth: w || 480, imageCompressionQuality: 70 }, 6000)).imageData; } catch (e) { return ''; } }
    async size(slot) {
      const { sceneItemId } = await this.call('GetSceneItemId', { sceneName: slot.scene, sourceName: slot.name });
      const t = (await this.call('GetSceneItemTransform', { sceneName: slot.scene, sceneItemId })).sceneItemTransform; return t.sourceWidth > 0 ? t.sourceWidth + 'x' + t.sourceHeight : '';
    }
    async until(fn, ms, step) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await wait(step || 300); } }

    /* 建立全新的場景集合；失敗時切回原本的設定 */
    async importAll(o, say) {
      await this.guard();
      const old = await this.call('GetSceneCollectionList'), oldP = await this.call('GetProfileList');
      let name = C.BASE; for (let i = 2; old.sceneCollections.includes(name); i++) name = C.BASE + ' ' + i;
      try {
        say('建立設定檔', 10);
        if (oldP.profiles.includes(C.BASE)) { if (oldP.currentProfileName !== C.BASE) await this.call('SetCurrentProfile', { profileName: C.BASE }); }
        else await this.call('CreateProfile', { profileName: C.BASE });
        if (!await this.until(async () => (await this.call('GetProfileList')).currentProfileName === C.BASE, 10000)) throw new Error('OBS 沒有切換到新的設定檔');
        await this.call('SetVideoSettings', { baseWidth: o.w, baseHeight: o.h, outputWidth: o.w, outputHeight: o.h, fpsNumerator: 30, fpsDenominator: 1 });
        for (const [c, k, v] of [['Output', 'Mode', 'Simple'], ['SimpleOutput', 'VBitrate', String(C.bitrate(o.h))], ['SimpleOutput', 'ABitrate', '160']]) await this.call('SetProfileParameter', { parameterCategory: c, parameterName: k, parameterValue: v });
        say('建立場景集合', 25);
        await this.call('CreateSceneCollection', { sceneCollectionName: name }, 40000);
        if (!await this.until(async () => (await this.call('GetSceneCollectionList')).currentSceneCollectionName === name, 15000)) throw new Error('OBS 沒有切換到新的場景集合');
        const before = (await this.call('GetSceneList')).scenes.map(s => s.sceneName);
        const special = Object.values(await this.call('GetSpecialInputs')).filter(Boolean);
        for (const n of special) await this.call('SetInputMute', { inputName: n, inputMuted: true });
        const scenes = C.layout(o), made = new Set();
        for (const [i, sc] of scenes.entries()) {
          say('建立場景：' + sc.name, 35 + Math.round(35 * i / scenes.length));
          await this.call('CreateScene', { sceneName: sc.name });
          await this.call('SetCurrentProgramScene', { sceneName: sc.name }); /* OBS 把新場景插在目前場景之後，切過去才會依序排列 */
          await this.addTo(sc.name, C.MIC, C.KIND.mic, {}, made);
          for (const it of sc.items) {
            const id = await this.addTo(sc.name, it.source, C.KIND.cam, {}, made);
            await this.call('SetSceneItemTransform', { sceneName: sc.name, sceneItemId: id, sceneItemTransform: C.transform(it) });
          }
        }
        await this.call('SetCurrentProgramScene', { sceneName: scenes[0].name });
        for (const s of before) await this.call('RemoveScene', { sceneName: s });
        await this.until(async () => (await this.call('GetSceneList')).scenes.length === scenes.length, 5000);
        for (const s of C.SLOTS) if (!o.skip.includes(s.key)) await this.call('SetInputMute', { inputName: s.name, inputMuted: true }).catch(e => { if (e.code !== 604) throw e; }); /* 604：來源沒有音軌 */
        return { name, scenes, special };
      } catch (e) {
        say('發生問題，切回原本的設定', 90);
        try { await this.call('SetCurrentSceneCollection', { sceneCollectionName: old.currentSceneCollectionName }, 40000); } catch (x) { /* 已在原集合 */ }
        try { await this.call('SetCurrentProfile', { profileName: oldP.currentProfileName }); } catch (x) { /* 已在原設定檔 */ }
        throw e;
      }
    }
    async addTo(scene, source, kind, settings, made) {
      if (made.has(source)) return (await this.call('CreateSceneItem', { sceneName: scene, sourceName: source })).sceneItemId;
      made.add(source); return (await this.call('CreateInput', { sceneName: scene, inputName: source, inputKind: kind, inputSettings: settings })).sceneItemId;
    }
    /* 換上裝置：先全部放開再接上，避免互搶。指定解析度失敗時改用裝置預設值 */
    async setCams(map, res) {
      const keys = Object.keys(map), slot = k => C.SLOTS.find(s => s.key === k), used = {};
      for (const k of keys) await this.call('SetInputSettings', { inputName: slot(k).name, inputSettings: { [C.KIND.camProp]: '' } });
      await wait(700);
      for (const k of keys) {
        if (!map[k]) continue;
        await this.call('SetInputSettings', { inputName: slot(k).name, inputSettings: C.camSettings(map[k], res[k] || '') });
        used[k] = res[k] || '';
      }
      for (const k of keys) {
        if (!map[k] || await this.until(() => this.size(slot(k)), 5000) || !res[k]) continue;
        await this.call('SetInputSettings', { inputName: slot(k).name, inputSettings: C.camSettings(map[k], '') }); used[k] = '';
        await this.until(() => this.size(slot(k)), 5000);
      }
      return used;
    }
    async setMic(value, mul) {
      if (value) await this.call('SetInputSettings', { inputName: C.MIC, inputSettings: { [C.KIND.micProp]: value } });
      await this.call('SetInputMute', { inputName: C.MIC, inputMuted: false });
      if (mul) await this.call('SetInputVolume', { inputName: C.MIC, inputVolumeMul: mul });
      return !(await this.call('GetInputMute', { inputName: C.MIC })).inputMuted;
    }
    async current() {
      const have = await this.names(), out = {}, res = {};
      for (const s of C.SLOTS) if (have.includes(s.name)) { const g = (await this.call('GetInputSettings', { inputName: s.name })).inputSettings; out[s.key] = g[C.KIND.camProp] || ''; res[s.key] = g.res_type === 1 ? g.resolution || '' : ''; }
      return { cams: out, res, mic: have.includes(C.MIC) ? ((await this.call('GetInputSettings', { inputName: C.MIC })).inputSettings[C.KIND.micProp] || 'default') : '' };
    }
  }
  if (typeof module !== 'undefined') module.exports = Obs; else root.Obs = Obs;
})(globalThis);
