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
/* 純函式：裝置比對、畫面與音量判斷、OBS 場景設定、設定檔產生、ZIP。瀏覽器與 Node 測試共用。 */
(function (root) {
  'use strict';
  const SLOTS = [
    { key: 'cam1', name: '攝影機 1', scene: '攝影機 1 全畫面' },
    { key: 'cam2', name: '攝影機 2', scene: '攝影機 2 全畫面' },
    { key: 'cam3', name: '攝影機 3', scene: '攝影機 3 全畫面' },
    { key: 'laptop', name: '筆電畫面', scene: '筆電全畫面' }
  ];
  const MIC = '麥克風', PIP = '筆電＋講者', QUAD = '四分割', BASE = '直播檢查台';
  const KIND = { cam: 'dshow_input', camProp: 'video_device_id', mic: 'wasapi_input_capture', micProp: 'device_id' };
  const VIRTUAL = /obs[\s-]*virtual[\s-]*camera/i;

  /* 瀏覽器名稱「Name (046d:082d)」拆成名稱與硬體代碼 */
  function parseLabel(label) {
    const m = /^(.*?)\s*\(([0-9a-f]{4}):([0-9a-f]{4})\)\s*$/i.exec(label || '');
    return m ? { name: m[1].trim(), hw: (m[2] + ':' + m[3]).toLowerCase() } : { name: (label || '').trim(), hw: '' };
  }
  /* OBS 裝置值「名稱:路徑」；名稱與路徑中的 # 與 : 會被編碼 */
  function parseObsId(value) {
    const i = (value || '').indexOf(':');
    const dec = s => s.replace(/#3A/g, ':').replace(/#22/g, '#');
    const name = dec(i < 0 ? value || '' : value.slice(0, i)), path = i < 0 ? '' : dec(value.slice(i + 1));
    const m = /vid_([0-9a-f]{4})&pid_([0-9a-f]{4})/i.exec(path);
    return { name, path, hw: m ? (m[1] + ':' + m[2]).toLowerCase() : '' };
  }
  /* 找內建前鏡頭：排除紅外線、後鏡頭與虛擬攝影機；不是剛好一台就不猜 */
  function findFront(devs) {
    const hit = devs.filter(d => /integrated|built-?in|internal|front|facetime|easycamera|truevision|內建|內置|前置|前鏡頭/i.test(d.label) && !/\bir\b|infrared|紅外|rear|\bback\b|後置|後鏡頭/i.test(d.label) && !VIRTUAL.test(d.label));
    return hit.length === 1 ? hit[0] : null;
  }
  /* 設備打不開的原因。state 為瀏覽器權限狀態 */
  function blockReason(e, state) {
    if (e.name === 'NotAllowedError') return /system/i.test(e.message || '') || state === 'granted' ? 'windows' : state === 'denied' ? 'blocked' : 'dismissed';
    return ({ NotReadableError: 'busy', AbortError: 'busy', NotFoundError: 'missing', OverconstrainedError: 'missing' })[e.name] || 'other';
  }
  function usable(items) {
    return (items || []).filter(i => i.itemEnabled !== false && i.itemValue && !VIRTUAL.test(i.itemName));
  }
  const modelOf = it => { const p = parseObsId(it.itemValue); return (p.name || it.itemName) + '|' + p.hw; };
  function sameModel(items, value) {
    const it = items.find(i => i.itemValue === value);
    return it ? items.filter(i => modelOf(i) === modelOf(it)) : [];
  }
  function candidates(items, label) {
    const b = parseLabel(label);
    const hit = items.filter(i => { const p = parseObsId(i.itemValue); return i.itemName.trim() === b.name && (!b.hw || !p.hw || p.hw === b.hw); });
    return hit.length || !b.hw ? hit : items.filter(i => parseObsId(i.itemValue).hw === b.hw);
  }
  /* 測試階段選好的裝置 → OBS 裝置。同型號只先排入，一律標示需人工確認 */
  function assignFromTest(slots, items) {
    const used = new Set(), out = {};
    for (const s of slots) {
      if (s.skip) { out[s.key] = { skip: true }; continue; }
      const all = candidates(items, s.label), pick = all.find(i => !used.has(i.itemValue));
      if (pick) used.add(pick.itemValue);
      out[s.key] = { value: pick ? pick.itemValue : '', needConfirm: !pick || all.length > 1 };
    }
    return out;
  }
  /* 換 USB 孔後：仍有效的保留；失效的只有在同型號唯一時才自動換上 */
  function remap(current, items) {
    const out = {}, valid = new Set(items.map(i => i.itemValue));
    const used = new Set(Object.values(current).filter(v => valid.has(v)));
    for (const key of Object.keys(current)) {
      const v = current[key];
      if (valid.has(v)) { out[key] = { value: v, changed: false, needConfirm: sameModel(items, v).length > 1 }; continue; }
      const old = parseObsId(v);
      const model = v ? items.filter(i => { const p = parseObsId(i.itemValue); return p.name === old.name && p.hw === old.hw; }) : [];
      const twin = Object.keys(current).filter(k => { const p = parseObsId(current[k]); return p.name === old.name && p.hw === old.hw; }).length > 1;
      if (model.length === 1 && !twin && !used.has(model[0].itemValue)) {
        used.add(model[0].itemValue); out[key] = { value: model[0].itemValue, changed: true, needConfirm: false };
      } else out[key] = { value: '', changed: true, needConfirm: true };
    }
    return out;
  }
  const cleanMic = s => (s || '').replace(/^(預設|通訊|Default|Communications)\s*-\s*/i, '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim();
  function matchMic(items, label) {
    const hit = usable(items).filter(i => i.itemValue !== 'default' && i.itemValue !== 'communications' && i.itemName.trim() === cleanMic(label));
    return hit.length === 1 ? hit[0].itemValue : '';
  }
  /* 影像判斷：data 為 RGBA */
  function judgeFrame(data) {
    let n = 0, s = 0, q = 0;
    for (let i = 0; i < data.length; i += 4) { const y = .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2]; n++; s += y; q += y * y; }
    const mean = s / n, sd = Math.sqrt(Math.max(0, q / n - mean * mean));
    if (mean < 10 && sd < 6) return 'black';
    return sd < 2 ? 'flat' : 'ok';
  }
  const toDb = v => v > 0 ? 20 * Math.log10(v) : -Infinity;
  function judgeMic(peak) {
    const db = toDb(peak);
    if (db < -80) return { level: 'red', text: '完全沒有訊號，多半是麥克風被靜音或選錯裝置' };
    if (db < -50) return { level: 'red', text: '幾乎沒有聲音，請檢查靜音鍵與輸入裝置' };
    if (db < -35) return { level: 'yellow', text: '聲音太小，請調高麥克風音量或靠近一點，再測一次' };
    if (db > -1) return { level: 'yellow', text: '聲音太大會破音，請調低麥克風音量，再測一次' };
    return { level: 'green', text: '音量正常' };
  }

  /* 場景配置。每個來源都放在固定方框內等比縮放，換攝影機也不會移位 */
  function layout(opt) {
    const W = opt.w, H = opt.h, on = SLOTS.filter(s => !opt.skip.includes(s.key));
    const has = k => on.some(s => s.key === k), nm = k => SLOTS.find(s => s.key === k).name;
    const scenes = on.map(s => ({ name: s.scene, items: [{ source: s.name, x: 0, y: 0, w: W, h: H }] }));
    if (has('laptop') && has(opt.pipCam)) {
      const w = Math.round(W * .26), h = Math.round(H * .26), m = Math.round(H * .03);
      const x = opt.pipPos.includes('r') ? W - w - m : m, y = opt.pipPos.includes('b') ? H - h - m : m;
      scenes.push({ name: PIP, items: [{ source: nm('laptop'), x: 0, y: 0, w: W, h: H }, { source: nm(opt.pipCam), x, y, w, h }] });
    }
    if (on.length > 1) scenes.push({ name: QUAD, items: SLOTS.map((s, i) => ({ key: s.key, source: s.name, x: (i % 2) * W / 2, y: (i >> 1) * H / 2, w: W / 2, h: H / 2 })).filter(i => has(i.key)) });
    return scenes;
  }
  const transform = i => ({ positionX: i.x, positionY: i.y, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: i.w, boundsHeight: i.h, rotation: 0, scaleX: 1, scaleY: 1 });
  function camSettings(value, res) {
    const s = { video_device_id: value, audio_output_mode: 0, deactivate_when_not_showing: false, active: true, video_format: 0 };
    return res ? Object.assign(s, { res_type: 1, resolution: res, last_resolution: res, frame_interval: -1 }) : Object.assign(s, { res_type: 0 });
  }

  const uuid = () => { const b = new Uint8Array(16); root.crypto.getRandomValues(b); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; const h = [...b].map(x => x.toString(16).padStart(2, '0')).join(''); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-'); };
  /* 產生 OBS 可匯入的場景集合 */
  function collectionJson(o) {
    const src = (name, id, settings, extra) => Object.assign({ prev_ver: 503316480, name, uuid: uuid(), id, versioned_id: id, settings, mixers: 255, sync: 0, flags: 0, volume: 1, balance: .5, enabled: true, muted: false, 'push-to-mute': false, 'push-to-mute-delay': 0, 'push-to-talk': false, 'push-to-talk-delay': 0, hotkeys: {}, deinterlace_mode: 0, deinterlace_field_order: 0, monitoring_type: 0, private_settings: {} }, extra);
    const inputs = SLOTS.filter(s => o.cams[s.key]).map(s => src(s.name, KIND.cam, camSettings(o.cams[s.key].value, o.cams[s.key].res), { muted: true }));
    inputs.push(src(MIC, KIND.mic, { [KIND.micProp]: o.mic }, { volume: o.micMul }));
    const id = n => inputs.find(i => i.name === n).uuid;
    const scenes = o.scenes.map(sc => {
      const items = [{ source: MIC, x: 0, y: 0, w: 0, h: 0 }].concat(sc.items).map((it, i) => ({ name: it.source, source_uuid: id(it.source), visible: true, locked: false, rot: 0, pos: { x: it.x, y: it.y }, scale: { x: 1, y: 1 }, align: 5, bounds_type: it.w ? 2 : 0, bounds_align: 0, bounds_crop: false, bounds: { x: it.w, y: it.h }, crop_left: 0, crop_top: 0, crop_right: 0, crop_bottom: 0, id: i + 1, group_item_backup: false, scale_filter: 'disable', blend_method: 'default', blend_type: 'normal', show_transition: { duration: 0 }, hide_transition: { duration: 0 }, private_settings: {} }));
      return src(sc.name, 'scene', { id_counter: items.length, custom_size: false, items }, { mixers: 0 });
    });
    return { name: o.name, current_scene: o.scenes[0].name, current_program_scene: o.scenes[0].name, scene_order: o.scenes.map(s => ({ name: s.name })), sources: inputs.concat(scenes), groups: [], quick_transitions: [], transitions: [], saved_projectors: [], current_transition: 'Fade', transition_duration: 300, preview_locked: false, scaling_enabled: false, scaling_level: 0, scaling_off_x: 0, scaling_off_y: 0, modules: {} };
  }
  const bitrate = h => h >= 1080 ? 6000 : 4000;
  function profileIni(name, w, h) {
    return ['[General]', 'Name=' + name, '', '[Video]', 'BaseCX=' + w, 'BaseCY=' + h, 'OutputCX=' + w, 'OutputCY=' + h, 'FPSType=0', 'FPSCommon=30', '', '[Output]', 'Mode=Simple', '', '[SimpleOutput]', 'VBitrate=' + bitrate(h), 'ABitrate=160', ''].join('\r\n');
  }

  /* 不壓縮的 ZIP（檔名為 UTF-8） */
  function zip(files) {
    const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
    const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
    const crc = b => { let c = -1; for (const x of b) c = T[(c ^ x) & 255] ^ c >>> 8; return (c ^ -1) >>> 0; };
    const d = new Date(), date = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate(), time = d.getHours() << 11 | d.getMinutes() << 5;
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.text), c = crc(data);
      const head = (sig, central) => {
        const v = new DataView(new ArrayBuffer(central ? 46 : 30)); let p = 0; const u2 = x => { v.setUint16(p, x, true); p += 2; }, u4 = x => { v.setUint32(p, x, true); p += 4; };
        u4(sig); if (central) u2(20); u2(20); u2(0x800); u2(0); u2(time); u2(date); u4(c); u4(data.length); u4(data.length); u2(name.length); u2(0);
        if (central) { u2(0); u2(0); u2(0); u4(0); u4(off); } return new Uint8Array(v.buffer);
      };
      dir.push(head(0x02014b50, true), name);
      const h = head(0x04034b50, false); parts.push(h, name, data); off += h.length + name.length + data.length;
    }
    const size = dir.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    const all = parts.concat(dir, new Uint8Array(e.buffer)), out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0;
    for (const b of all) { out.set(b, p); p += b.length; } return out;
  }
  /* 小工具帶回的結果：#prep=1&sys=80&mic=80&apps=80&n=3&t=秒&m=名稱 */
  function parsePrep(hash, now) {
    const q = new URLSearchParams((hash || '').replace(/^#/, '')); if (q.get('prep') !== '1') return null;
    const num = k => /^-?\d{1,10}$/.test(q.get(k) || '') ? +q.get(k) : -1, age = now / 1000 - num('t');
    const r = { def: q.get('def'), sys: num('sys'), mic: num('mic'), apps: num('apps'), n: num('n'), micName: (q.get('m') || '').slice(0, 120), fresh: age > -120 && age < 900 };
    const near = (a, b) => Math.abs(a - b) <= 1;
    r.ok = r.fresh && near(r.sys, 80) && near(r.mic, 100) && (r.n === 0 || near(r.apps, 80)); return r;
  }
  /* 只用一個鏡頭、而且只勾會議軟體時，直接用該鏡頭，不經過 OBS */
  const APPS = { zoom: { name: 'Zoom', url: 'zoommtg://' }, teams: { name: 'Teams', url: 'msteams://' } }, VCAM = 'OBS Virtual Camera';
  const isDirect = (uses, used) => uses.length > 0 && uses.every(u => APPS[u]) && used.length === 1;
  /* 測試過的麥克風是不是 Windows 的一般預設與通訊預設。瀏覽器以 default、communications 兩個項目表示 */
  function defaultMic(devs, label) {
    const name = cleanMic(label), get = id => devs.find(d => d.kind === 'audioinput' && d.deviceId === id && d.label);
    const a = get('default'), b = get('communications'); if (!name || !a) return 'unknown';
    return [a, b].filter(Boolean).every(d => cleanMic(d.label) === name) ? 'ok' : 'diff';
  }
  const api = { APPS, VCAM, isDirect, cleanMic, defaultMic, SLOTS, MIC, PIP, QUAD, BASE, KIND, VIRTUAL, parseLabel, parseObsId, usable, sameModel, findFront, blockReason, candidates, assignFromTest, remap, matchMic, judgeFrame, judgeMic, toDb, layout, transform, camSettings, collectionJson, profileIni, bitrate, zip, parsePrep };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(globalThis);
