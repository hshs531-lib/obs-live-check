/** 版本紀錄 直播前檢查台 
 * 版本：20261228_v2
 *
 * ── 近 5 版更新概要 ──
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
(function () {
  'use strict';
  const VERSION = '20261228_v2';
  const C = Core, $ = id => document.getElementById(id), STORE = 'obs-live-check';
  const LABEL = { green: '通過', yellow: '注意', red: '未通過', idle: '未檢查' };
  const USES = { yt: 'YouTube 直播', rec: '錄影', zoom: 'Zoom', teams: 'Teams' };
  const el = (t, p, ...k) => { const e = Object.assign(document.createElement(t), p || {}); e.append(...k); return e; };
  const store = { get() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; } }, put(o) { try { localStorage.setItem(STORE, JSON.stringify(Object.assign(this.get(), o))); } catch (e) { /* 無法儲存時略過 */ } } };
  const saved = store.get(), obs = new Obs();
  const S = { step: 1, prep: null, uses: new Set(saved.uses || Object.keys(USES)), devs: [], mics: [], mic: { level: 'idle', text: '尚未測試' }, micLabel: '', imported: null, busy: false, remap: false,
    slots: C.SLOTS.map(s => ({ ...s, id: '', label: '', res: '', skip: false, ok: false, level: 'idle', text: '尚未開啟', snap: (saved.snaps || {})[s.key] || '' })), map: {}, items: [], micItems: [], obsPeak: 0, obsMic: { level: 'idle', text: '請對麥克風說話' } };
  window.__S = S;
  const slot = k => S.slots.find(s => s.key === k);
  const tag = (level, text) => el('span', { className: 'tag ' + level, textContent: text || LABEL[level] });
  const say = (id, t, bad) => { $(id).textContent = t; $(id).className = 'msg' + (bad ? ' e' : ''); };
  const setMeter = (m, peak) => { const db = Math.max(-60, C.toDb(peak)); m.firstElementChild.style.width = (db + 60) / 60 * 100 + '%'; m.setAttribute('aria-valuenow', Math.round(db)); };
  function lock(t, p) { $('lock').classList.toggle('hide', !t); S.busy = !!t; if (t) { $('lockT').textContent = t; $('lockB').style.width = (p || 0) + '%'; } }
  async function run(msgId, title, fn) {
    if (S.busy) return; lock(title, 5); say(msgId, '');
    try { await fn(); } catch (e) { say(msgId, e.message || '發生錯誤，請再試一次', true); } finally { lock(''); }
  }

  /* 步驟 */
  const STEPS = ['準備', '畫面', '聲音', '總檢查', '匯入', '核對'];
  function go(n) {
    S.step = n; for (let i = 1; i <= 6; i++) $('p' + i).classList.toggle('hide', i !== n);
    $('steps').replaceChildren(...STEPS.map((t, i) => { const li = el('li', { className: i + 1 === n ? 'on' : i + 1 < n ? 'done' : '' }, el('b', { textContent: i + 1 }), el('span', { textContent: t })); if (i + 1 === n) li.setAttribute('aria-current', 'step'); return li; }));
    if (n === 4) lights(); scrollTo(0, 0); enter(n);
  }

  /* 設備權限：已允許就直接用；還沒決定時先由網頁詢問，選「這次不用」不會變成瀏覽器的封鎖 */
  const PERM = { cam: ['camera'], mic: ['microphone'], obs: ['loopback-network', 'local-network-access'] }, later = new Set(), agreed = new Set(), blocked = {}, watch = {};
  const ASK = { cam: ['需要使用攝影機', '要開啟攝影機，才能看到每一路的畫面。'], mic: ['需要使用麥克風', '要開啟麥克風，才能檢查聲音。'], obs: ['需要連到這台電腦的 OBS', '要連到 OBS，才能匯入設定與核對畫面。'] };
  async function perm(kind) {
    for (const name of PERM[kind]) try {
      const p = await navigator.permissions.query({ name });
      if (!watch[kind]) { watch[kind] = p; p.onchange = () => { if (p.state === 'granted') { later.delete(kind); retry(kind); } }; }
      return p.state;
    } catch (e) { /* 這個瀏覽器不支援查詢 */ }
    return 'unknown';
  }
  function ask(kind) {
    return new Promise(ok => {
      const d = $('ask'); if (d.open) return ok(false);
      $('askT').textContent = ASK[kind][0]; $('askB').textContent = ASK[kind][1]; $('askH').textContent = '按「允許」後，瀏覽器會再確認一次。請選「造訪網站時允許」或「允許」，以後就不會再問。';
      let v = false; $('askYes').onclick = () => { v = true; d.close(); }; $('askLater').onclick = () => d.close(); d.onclose = () => ok(v); d.showModal();
    });
  }
  /* 回傳是否可以開始使用設備；manual 表示由使用者按按鈕觸發 */
  async function allow(kind, box, manual) {
    const st = await perm(kind); if (st === 'granted' || st === 'unknown') return true;
    if (st === 'denied') { notice(box, kind, 'blocked'); return false; }
    if (agreed.has(kind)) return true; /* 已在網頁按過允許，不再重複詢問 */
    if ((manual || !later.has(kind)) && await ask(kind)) { later.delete(kind); agreed.add(kind); return true; }
    later.add(kind); notice(box, kind, 'later'); return false;
  }
  const NAME = { cam: '攝影機', mic: '麥克風', obs: 'OBS 連線' };
  const site = k => ['按網址列左側的網站設定圖示。', `找到「${k === 'obs' ? '本機或區域網路存取' : NAME[k]}」，改成「允許」。`, '改好後，這一頁會自動再試。'];
  const WHY = {
    blocked: k => [`瀏覽器封鎖了${NAME[k]}`, site(k)],
    dismissed: k => [`還沒有允許使用${NAME[k]}`, ['按下方的「再問我一次」。', '瀏覽器詢問時，選「允許」。']],
    later: k => [`這次先不使用${NAME[k]}`, ['下次開啟檢查台時會再提醒。現在想使用，請按下方的「再問我一次」。']],
    windows: k => [`Windows 沒有允許瀏覽器使用${NAME[k]}`, ['按下方按鈕開啟 Windows 設定。', `開啟「${NAME[k]}存取」和「允許桌面應用程式存取」。`, '回到這一頁會自動再試。']],
    busy: k => [k === 'cam' ? '有鏡頭被其他程式占用' : '麥克風被其他程式占用', ['請關閉 OBS、Zoom、Teams 或相機程式。', k === 'cam' ? '仍打不開時，可能是 USB 頻寬不足，請改插其他 USB 孔。' : '再按「重新開啟麥克風」。', '關閉後會自動再試。']],
    missing: k => [`沒有找到${NAME[k]}`, ['檢查 USB 線與電源。', '插上後會自動重新偵測。']],
    other: k => [`${NAME[k]}無法開啟`, ['請重新插拔裝置，再按重新偵測。']]
  };
  function notice(box, kind, why) {
    blocked[kind] = why; const b = $(box); if (!why) return b.replaceChildren();
    const [t, steps] = WHY[why](kind), e = el('div', { className: 'alert' + (why === 'later' || why === 'dismissed' ? ' info' : '') }, el('h3', { textContent: t }), el('ol', {}, ...steps.map(x => el('li', { textContent: x })))); e.setAttribute('role', 'alert');
    if (why === 'later' || why === 'dismissed') e.append(el('button', { className: 'btn sm', textContent: '再問我一次', onclick: () => retry(kind, true) }));
    if (why === 'windows') e.append(el('a', { className: 'btn sm', href: kind === 'cam' ? 'ms-settings:privacy-webcam' : 'ms-settings:privacy-microphone', textContent: '開啟 Windows 設定' }));
    b.replaceChildren(e);
  }
  function retry(kind, manual) { if (kind === 'cam' && S.step === 2) openCams(manual); if (kind === 'mic' && S.step === 3) openMic(undefined, manual); if (kind === 'obs' && S.step === 5) probe(manual); }
  function enter(n) {
    if (n === 2) { S.closed = false; if (!S.slots.some(s => s.stream)) openCams(); }
    if (n === 3 && !micStream) openMic();
    if (n === 5 && !obs.ready) probe();
  }
  addEventListener('focus', () => { for (const k of ['cam', 'mic']) if (blocked[k] === 'windows') retry(k); });

  /* 1 準備 */
  function drawPrep() {
    const p = S.prep, b = $('prepBox'); let lv = 'idle', t = '尚未執行環境準備。';
    if (p) {
      const v = x => x < 0 ? '沒有找到' : x === 0 ? '靜音或 0%' : x + '%';
      lv = p.ok ? 'green' : 'red';
      t = !p.fresh ? '這是較早的結果，請重新執行小工具。' : `系統 ${v(p.sys)}、麥克風 ${v(p.mic)}${p.micName ? '（' + p.micName + '）' : ''}、程式 ${p.n ? v(p.apps) : '目前沒有使用聲音的程式'}。${p.ok ? '' : '有項目沒有調到 80%，請重新執行或手動調整。'}`;
    }
    if (lv !== 'green' && $('manual').checked) { lv = 'yellow'; t = '由你手動調整，網頁無法核對數值。'; }
    S.prepLight = { level: lv, text: t }; b.replaceChildren(el('p', { className: 'note ' + lv, textContent: t }));
  }
  function readHash() { const p = C.parsePrep(location.hash, Date.now()); if (p) { S.prep = p; history.replaceState(null, '', location.pathname + location.search); drawPrep(); } }

  /* 2 畫面 */
  const CAMTXT = { blocked: '瀏覽器封鎖了攝影機', dismissed: '還沒有允許使用攝影機', windows: 'Windows 沒有允許使用攝影機', busy: '鏡頭被其他程式占用，或 USB 頻寬不足', missing: '找不到這台裝置，請檢查 USB 線', other: '鏡頭無法開啟，請重新插拔' };
  function drawCams() {
    $('cams').replaceChildren(...S.slots.map(s => {
      const v = el('video', { muted: true, playsInline: true, autoplay: true }), sel = el('select', { onchange: () => pick(s, sel.value) });
      sel.setAttribute('aria-label', s.name + '的裝置'); s.video = v; s.sel = sel; v.setAttribute('aria-label', s.name + '即時畫面');
      const ok = el('input', { type: 'checkbox', onchange: () => { s.ok = ok.checked; if (s.ok) snap(s); judge(s); } }), sk = el('input', { type: 'checkbox', checked: s.skip, onchange: () => { s.skip = sk.checked; s.err = ''; if (s.skip) { stop(s); s.id = ''; } judge(s); fill(); camNotice(); if (!s.skip) openCams(false, true); } }); s.skBox = sk;
      s.okBox = ok; s.head = el('span'); s.msg = el('p', { className: 'hint' }); s.ph = el('span');
      s.box = el('div', { className: 'slot' }, el('header', {}, el('h3', { textContent: s.name }), s.head), el('div', { className: 'view' }, v, s.ph), el('label', { className: 'f' }, '裝置', sel), s.msg,
        el('div', { className: 'checks' }, el('label', { className: 'chk' }, ok, '畫面正確'), el('label', { className: 'chk' }, sk, '這次不使用')));
      return s.box;
    })); fill(); S.slots.forEach(judge);
  }
  function fill() { for (const s of S.slots) { s.sel.replaceChildren(el('option', { value: '', textContent: S.devs.length ? '請選擇' : '尚未開啟' }), ...S.devs.map((d, i) => { const same = S.devs.filter(x => x.label === d.label).length > 1; return el('option', { value: d.deviceId, textContent: C.parseLabel(d.label).name + (same ? `（第 ${S.devs.slice(0, i + 1).filter(x => x.label === d.label).length} 台）` : '') }); })); s.sel.value = s.id; s.sel.disabled = s.skip || !S.devs.length; } }
  function stop(s) { if (s.stream) { s.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); s.stream = null; } if (s.video) { s.video.srcObject = null; s.video.classList.remove('live'); } s.seen = 0; }
  function stopAll() { S.slots.forEach(s => { stop(s); s.ok = false; s.err = ''; judge(s); }); $('stopCams').disabled = true; }
  async function pick(s, id) {
    const other = S.slots.find(o => o !== s && o.id === id && id), prev = s.id;
    stop(s); s.ok = false; s.id = id;
    if (other) { stop(other); other.id = prev; other.ok = false; }
    fill(); await start(s); if (other) await start(other); camNotice();
  }
  async function start(s) {
    s.err = ''; s.why = ''; const d = S.devs.find(x => x.deviceId === s.id); s.label = d ? d.label : ''; if (!d || s.skip) return judge(s);
    const tok = s.tok = {}; s.wait = true; judge(s);
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: s.id }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 }, resizeMode: 'none' } });
      if (s.tok !== tok || s.id !== d.deviceId) return st.getTracks().forEach(t => t.stop());
      s.stream = st; const t = st.getVideoTracks()[0], g = t.getSettings(); s.res = g.width + 'x' + g.height; s.video.srcObject = st; s.video.play().catch(() => {}); s.t0 = Date.now(); s.seen = 0; s.last = -1;
      t.onended = () => { stop(s); s.ok = false; s.why = 'missing'; s.err = '裝置已中斷，請檢查 USB 線。插回後會自動重新偵測'; judge(s); camNotice(); };
    } catch (e) { s.why = C.blockReason(e, await perm('cam')); s.err = CAMTXT[s.why]; } finally { s.wait = false; judge(s); }
  }
  const cv = el('canvas', { width: 64, height: 36 }), cx = cv.getContext('2d', { willReadFrequently: true });
  function look(src) { cx.drawImage(src, 0, 0, 64, 36); return C.judgeFrame(cx.getImageData(0, 0, 64, 36).data); }
  function snap(s) { try { const w = s.video.videoWidth, h = s.video.videoHeight; if (!w) return; const c = el('canvas', { width: 320, height: Math.round(320 * h / w) }); c.getContext('2d').drawImage(s.video, 0, 0, c.width, c.height); s.snap = c.toDataURL('image/jpeg', .7); saveSnaps(); } catch (e) { /* 截圖失敗不影響檢查 */ } }
  const saveSnaps = () => store.put({ snaps: Object.fromEntries(S.slots.map(s => [s.key, s.snap])) });
  function judge(s) {
    let lv = 'red', t = '';
    if (s.skip) { lv = 'yellow'; t = '這次不使用，不會建立這一路的場景'; }
    else if (s.err) t = s.err;
    else if (!s.stream) { lv = S.devs.length && !s.wait ? 'red' : 'idle'; t = s.wait ? '正在開啟…' : S.devs.length ? '沒有分配到裝置，請從選單選擇或勾選「這次不使用」' : S.opening ? '正在偵測裝置…' : '尚未開啟'; }
    else if (s.pic === 'none') t = '沒有畫面，裝置沒有送出影像';
    else if (s.pic === 'black') t = '畫面全黑，請檢查鏡頭蓋或筆電輸出';
    else if (s.pic === 'flat') t = '畫面只有單一顏色，可能沒有訊號';
    else if (s.pic !== 'ok') { lv = 'idle'; t = '正在判讀畫面…'; }
    else if (!s.ok) { lv = 'yellow'; t = `畫面正常（${s.res.replace('x', '×')}），請確認是「${s.name}」後勾選`; }
    else { lv = 'green'; t = `已確認（${s.res.replace('x', '×')}）`; }
    if (lv === 'red' || lv === 'idle') s.ok = false;
    s.level = lv; s.text = t; if (!s.box) return;
    s.box.className = 'slot ' + lv; s.head.replaceChildren(tag(lv, s.wait ? '開啟中' : '')); s.msg.textContent = t; s.ph.textContent = s.skip ? '不使用' : s.wait || S.opening ? '正在開啟…' : S.closed ? '鏡頭已關閉，按「重新偵測」可再開啟' : !S.devs.length ? '尚未開啟，請看上方說明' : s.id ? '沒有畫面' : '沒有分配裝置'; s.okBox.checked = s.ok; s.okBox.disabled = !s.stream || s.skip || !['ok'].includes(s.pic);
  }
  setInterval(() => {
    for (const s of S.slots) if (s.stream) {
      const v = s.video, moved = v.currentTime !== s.last; if (moved) { s.last = v.currentTime; s.seen = Date.now(); }
      if (v.videoWidth && s.seen && Date.now() - s.seen < 4000) { v.classList.add('live'); s.pic = look(v); } else s.pic = Date.now() - Math.max(s.t0, s.seen) > 5000 ? 'none' : 'wait';
      judge(s);
    }
    if (S.step === 4) lights();
  }, 700);
  const free = () => S.slots.filter(s => !s.skip && !s.stream);
  function camNotice() {
    const w = S.slots.filter(s => !s.skip && s.err).map(s => s.why), why = ['windows', 'blocked', 'dismissed', 'busy', 'missing', 'other'].find(x => w.includes(x));
    notice('n2', 'cam', why || (S.devs.length ? '' : 'missing')); $('skipRest').classList.toggle('hide', !S.devs.length || !free().length || free().length === S.slots.length);
  }
  async function listCams() { S.devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId && !C.VIRTUAL.test(d.label)); }
  /* keep：保留正在播放的畫面，只補上缺少的 */
  async function openCams(manual, keep) {
    if (S.opening) return; if (!navigator.mediaDevices) return say('camMsg', '這個瀏覽器不支援鏡頭測試，請用 Chrome 或 Edge 開啟正式網址。', true);
    S.opening = true; S.closed = false; $('openCams').disabled = true; notice('n2', 'cam', ''); say('camMsg', '');
    if (!keep) S.slots.forEach(s => { stop(s); s.err = ''; }); S.slots.forEach(judge);
    try {
      if (!await allow('cam', 'n2', manual)) return;
      if (obs.ready) obs.close();
      try {
        if (!keep) { const first = await navigator.mediaDevices.getUserMedia({ video: true }); first.getTracks().forEach(t => t.stop()); }
      } catch (e) { const why = C.blockReason(e, await perm('cam')); if (why !== 'busy' && why !== 'other') { S.devs = []; fill(); return notice('n2', 'cam', why); } }
      if (S.step !== 2) return; await listCams();
      const used = new Set(S.slots.filter(s => S.devs.some(d => d.deviceId === s.id)).map(s => s.id));
      const todo = S.slots.filter(s => !s.skip && !s.stream);
      for (const s of todo) if (!s.id || !S.devs.some(d => d.deviceId === s.id)) { const d = S.devs.find(x => !used.has(x.deviceId)); s.id = d ? d.deviceId : ''; if (d) used.add(d.deviceId); else s.err = ''; }
      S.slots.filter(s => s.skip).forEach(s => { s.id = ''; }); fill(); $('stopCams').disabled = false;
      for (const s of todo) { if (S.step !== 2 || S.closed) break; await start(s); }
      const n = S.slots.filter(s => !s.skip).length; say('camMsg', S.devs.length < n ? `找到 ${S.devs.length} 台影像裝置。其他裝置插上後會自動出現；用不到的可按「其餘都不使用」。` : `找到 ${S.devs.length} 台影像裝置。`); camNotice();
    } finally { S.opening = false; $('openCams').disabled = false; S.slots.forEach(judge); }
  }
  async function useFront() {
    if (!S.devs.length) await openCams(true); if (!S.devs.length) return;
    const d = C.findFront(S.devs); if (!d) return say('camMsg', '認不出哪一台是這台電腦的前鏡頭，請從「攝影機 1」的選單選擇。', true);
    const s = S.slots[0]; if (s.skip) { s.skip = false; s.skBox.checked = false; } if (s.id !== d.deviceId || !s.stream) await pick(s, d.deviceId); say('camMsg', '攝影機 1 已使用這台電腦的前鏡頭。'); camNotice();
  }
  function skipRest() { for (const s of free()) { stop(s); s.skip = true; s.id = ''; s.err = ''; s.skBox.checked = true; judge(s); } fill(); camNotice(); say('camMsg', '其餘已設為這次不使用。'); }
  /* 被占用時每 8 秒再試一次 */
  setInterval(() => { if (S.step !== 2 || S.opening || S.closed) return; const b = S.slots.filter(s => s.why === 'busy' && !s.stream && !s.skip && !s.wait); if (b.length) (async () => { S.opening = true; try { for (const s of b) await start(s); } finally { S.opening = false; S.slots.forEach(judge); camNotice(); } })(); }, 8000);

  /* 3 聲音 */
  let ac, an, buf, micStream, zero = 0, hold = 0, test = null;
  const setMic = (level, text) => { S.mic = { level, text }; $('micRes').className = 'note ' + level; $('micRes').textContent = text; };
  function stopMic() { if (micStream) micStream.getTracks().forEach(t => { t.onended = null; t.stop(); }); micStream = null; test = null; $('talk').disabled = true; setMeter($('meter'), 0); }
  async function openMic(id, manual) {
    if (S.micOpening) return; S.micOpening = true; stopMic(); setMic('idle', '尚未測試'); notice('n3', 'mic', '');
    try {
    if (!await allow('mic', 'n3', manual)) return;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const t = micStream.getAudioTracks()[0]; S.micLabel = t.label; t.onended = () => { stopMic(); setMic('red', '麥克風已中斷'); notice('n3', 'mic', 'missing'); };
      t.onmute = () => setMic('red', '麥克風被系統靜音，請解除後重新測試。');
      S.mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
      $('micSel').replaceChildren(...S.mics.map(d => el('option', { value: d.deviceId, textContent: d.label }))); $('micSel').value = t.getSettings().deviceId; $('micSel').disabled = false;
      ac = ac || new AudioContext(); ac.resume(); an = ac.createAnalyser(); an.fftSize = 4096; buf = new Float32Array(an.fftSize); ac.createMediaStreamSource(micStream).connect(an);
      zero = Date.now(); $('talk').disabled = false;
      const p = S.prep; if (p && p.micName && !t.label.includes(p.micName)) setMic('idle', `小工具調整的是「${p.micName}」，這裡選的是另一支。請確認選對麥克風，再開始測試。`);
    } catch (e) { const why = C.blockReason(e, await perm('mic')); notice('n3', 'mic', why); setMic('red', '麥克風沒有開啟，請依上方說明處理'); }
    } finally { S.micOpening = false; if (S.step !== 3 && S.step !== 4 && micStream) stopMic(); }
  }
  setInterval(() => {
    if (!micStream) return; an.getFloatTimeDomainData(buf); let p = 0; for (const x of buf) p = Math.max(p, Math.abs(x));
    setMeter($('meter'), hold = Math.max(p, hold * .8)); if (p > 1e-5) zero = Date.now();
    if (test) { test.peak = Math.max(test.peak, p); const left = Math.ceil((test.end - Date.now()) / 1000); if (left > 0) $('micRes').textContent = `請說話，還有 ${left} 秒…`; else { const r = C.judgeMic(test.peak); test = null; $('talk').disabled = false; $('talk').textContent = '重新測試'; setMic(r.level, r.text); } }
    else if (Date.now() - zero > 3000 && S.mic.level !== 'red') setMic('red', '完全沒有訊號，多半是麥克風被靜音。解除後請重新測試。');
  }, 80);
  function talk() { test = { peak: 0, end: Date.now() + 5000 }; $('talk').disabled = true; setMic('idle', '請說話，還有 5 秒…'); }

  /* 4 總檢查 */
  const row = (level, name, text) => el('li', {}, tag(level), el('b', { textContent: name }), el('span', { textContent: text }));
  function lights() {
    const L = [[S.prepLight.level, '音量設定', S.prepLight.text], ...S.slots.map(s => [s.level, s.name, s.text]), [S.mic.level, '麥克風', S.mic.text]];
    const used = S.slots.filter(s => !s.skip), pass = ['green', 'yellow'].includes(S.prepLight.level) && used.length > 0 && used.every(s => s.level === 'green') && S.mic.level === 'green';
    $('lights').replaceChildren(...L.map(l => row(...l))); $('release').disabled = !pass;
    say('gate', pass ? '檢查通過。下一步會先放開鏡頭與麥克風，再由 OBS 使用。' : '還不能匯入：請完成標示「未通過」「未檢查」的項目；每路畫面都要勾選「畫面正確」。', !pass); return pass;
  }

  /* 5 連線與匯入 */
  let probing = false;
  async function probe(manual) {
    if (probing || obs.ready || S.step !== 5) return; probing = true;
    try {
      if (!await allow('obs', 'n5', manual)) return;
      while (S.step === 5 && !obs.ready) {
        const port = +$('port').value.trim(); if (S.busy || document.hidden || !(port > 0 && port < 65536)) { await new Promise(r => setTimeout(r, 1500)); continue; }
        const up = await Obs.probe(port); if (S.step !== 5 || obs.ready) break; if (!up && await perm('obs') === 'denied') return notice('n5', 'obs', 'blocked');
        $('n5').replaceChildren(el('div', { className: 'alert ' + (up ? 'good' : 'info') }, el('h3', { textContent: up ? '已找到 OBS，請輸入密碼後連線' : '還沒偵測到 OBS，請依下方步驟開啟' })));
        await new Promise(r => setTimeout(r, up ? 8000 : 4000));
      }
      if (obs.ready) $('n5').replaceChildren();
    } finally { probing = false; }
  }
  function toConnect(remap) {
    S.remap = remap; $('t5').textContent = remap ? '連線到 OBS，檢查裝置' : '匯入 OBS';
    $('doImport').classList.toggle('hide', remap); $('opts').classList.toggle('hide', !obs.ready); $('opts').querySelector('.row').classList.toggle('hide', remap); go(5); if (obs.ready) after();
  }
  async function connect(ev) {
    ev.preventDefault(); const port = $('port').value.trim();
    if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) return say('connMsg', '連接埠要是 1 到 65535 的數字，預設是 4455。', true);
    if (!await allow('obs', 'n5', true)) return;
    await run('connMsg', '連線到 OBS', async () => { if (obs.ready) obs.close(); await obs.connect(port, $('pw').value); $('pw').value = ''; const v = await obs.call('GetVersion'); $('n5').replaceChildren(); say('connMsg', `已連線，OBS 版本 ${v.obsVersion}`); await after(); });
  }
  async function after() {
    const l = await obs.call('GetSceneCollectionList'); S.colls = l.sceneCollections.filter(n => n === C.BASE || /^直播檢查台 \d+$/.test(n)); S.cur = l.currentSceneCollectionName;
    $('opts').classList.remove('hide'); $('exists').classList.toggle('hide', S.remap || !S.colls.length); $('doRemap').classList.toggle('hide', !S.colls.length); $('doRemap').textContent = S.remap ? '開始檢查並重新對應' : '重新對應現有設定';
    if (S.remap && !S.colls.length) say('connMsg', '這台 OBS 還沒有「直播檢查台」的設定，請先從第一步完成檢查與匯入。', true);
  }
  obs.on.close = () => { if (S.step >= 5) { say('connMsg', '與 OBS 的連線中斷，請確認 OBS 已開啟後重新連線。', true); if (S.step === 6) { go(5); $('opts').classList.add('hide'); } } };
  const opt = () => { const [w, h] = $('res').value.split('x').map(Number); return { w, h, pipCam: $('pipCam').value, pipPos: $('pipPos').value, skip: S.slots.filter(s => s.skip).map(s => s.key) }; };
  const doImport = () => run('connMsg', '準備匯入', async () => {
    if (!lights()) throw new Error('總檢查還沒通過，請回到檢查。');
    S.opt = opt(); S.micMul = +$('micVol').value; S.remap = false;
    S.imported = await obs.importAll(S.opt, lock); S.isNew = true; S.obsLabel = S.micLabel; lock('接上攝影機', 75);
    await load(async () => { const a = C.assignFromTest(S.slots, S.items); for (const s of S.slots) if (!s.skip) S.map[s.key] = { ...a[s.key], res: s.res, ok: !a[s.key].needConfirm }; await apply(); }, true);
  });
  const doRemap = () => run('connMsg', '讀取現有設定', async () => {
    const st = store.get(); const name = S.colls.includes(S.cur) ? S.cur : S.colls.includes(st.coll) ? st.coll : S.colls[0];
    if (name !== S.cur) { await obs.guard(); await obs.call('SetCurrentSceneCollection', { sceneCollectionName: name }, 40000); await obs.until(async () => (await obs.call('GetSceneCollectionList')).currentSceneCollectionName === name, 15000); }
    const p = await obs.call('GetProfileList'); if (p.profiles.includes(C.BASE) && p.currentProfileName !== C.BASE) { await obs.guard(); await obs.call('SetCurrentProfile', { profileName: C.BASE }); }
    S.imported = { name }; S.isNew = false; S.opt = Object.assign(opt(), st.opt || {}); S.micMul = st.micMul || 0; lock('比對裝置', 50); await load(detect, false);
  });
  async function load(how, isNew) {
    S.map = {}; const have = await obs.names(); if (!C.SLOTS.some(s => have.includes(s.name))) throw new Error('這個場景集合裡找不到檢查台建立的來源。');
    S.present = C.SLOTS.filter(s => have.includes(s.name)).map(s => s.key); S.opt.skip = C.SLOTS.map(s => s.key).filter(k => !S.present.includes(k));
    const first = C.SLOTS.find(s => have.includes(s.name)).name;
    S.items = await obs.items(first, C.KIND.camProp); S.micItems = await obs.items(C.MIC, C.KIND.micProp); await how();
    const cur = (await obs.current()).mic; const m = isNew ? C.matchMic(S.micItems, S.obsLabel) : S.micItems.some(i => i.itemValue === cur) ? cur : '';
    S.micVal = m; await obs.setMic(m, S.micMul); S.obsMic = { level: 'idle', text: m ? '請對麥克風說話' : '找不到原本的麥克風，請重新選擇' }; S.obsPeak = 0; S.said = false;
    S.sceneNames = (await obs.call('GetSceneList')).scenes.map(s => s.sceneName).reverse();
    if (!isNew && !store.get().opt) say('connMsg', ''); drawMaps(); go(6); store.put({ coll: S.imported.name, opt: { w: S.opt.w, h: S.opt.h, pipCam: S.opt.pipCam, pipPos: S.opt.pipPos }, micMul: S.micMul, uses: [...S.uses] });
  }
  async function detect() {
    const c = await obs.current(), r = C.remap(c.cams, S.items); let ch = 0;
    for (const k of Object.keys(r)) { S.map[k] = { ...r[k], res: c.res[k], ok: !r[k].needConfirm }; if (r[k].changed) ch++; }
    if (ch) await apply(Object.keys(r).filter(k => r[k].changed && r[k].value));
    const lost = Object.values(r).filter(x => !x.value).length; S.mapNote = lost ? `有 ${lost} 個來源需要你選擇裝置。` : ch ? `已自動重新對應 ${ch} 個來源，場景與版面不變。` : '裝置都沒有變動。';
  }
  async function apply(keys) {
    await obs.guard(); const v = {}, r = {}; for (const k of keys || Object.keys(S.map)) { v[k] = S.map[k].value; r[k] = S.map[k].res; }
    const used = await obs.setCams(v, r); for (const k in used) S.map[k].res = used[k];
  }

  /* 6 核對 */
  const itemName = i => { const g = C.sameModel(S.items, i.itemValue); return i.itemName + (g.length > 1 ? `（第 ${g.indexOf(i) + 1} 台）` : ''); };
  function drawMaps() {
    say('mapMsg', S.mapNote || ''); S.mapNote = '';
    $('maps').replaceChildren(...S.present.map(k => {
      const s = slot(k), m = S.map[k], img = el('img', { alt: 'OBS 的' + s.name }), sel = el('select', { onchange: () => swap(k, sel.value) }), ok = el('input', { type: 'checkbox', checked: m.ok, onchange: () => { m.ok = ok.checked; if (m.ok && m.shot) { s.snap = m.shot; saveSnaps(); } paint(k); } });
      sel.setAttribute('aria-label', s.name + '在 OBS 的裝置'); sel.append(el('option', { value: '', textContent: '請選擇裝置' }), ...S.items.map(i => el('option', { value: i.itemValue, textContent: itemName(i) }))); sel.value = m.value;
      const old = el('img', { alt: '上次確認的' + s.name }); if (s.snap) old.src = s.snap; m.img = img; m.okBox = ok; m.head = el('span'); m.msg = el('p', { className: 'hint' });
      m.box = el('div', { className: 'slot' }, el('header', {}, el('h3', { textContent: s.name }), m.head), el('div', { className: 'pair' }, el('figure', {}, el('div', { className: 'view' }, old, el('span', { textContent: '沒有紀錄' })), el('figcaption', { textContent: '上次確認' })), el('figure', {}, el('div', { className: 'view' }, img, el('span', { textContent: '沒有畫面' })), el('figcaption', { textContent: 'OBS 現在' }))),
        el('label', { className: 'f' }, '裝置', sel), m.msg, el('label', { className: 'chk' }, ok, '這一路正確')); return m.box;
    })); S.present.forEach(paint);
    $('obsMic').replaceChildren(el('option', { value: '', textContent: '請選擇麥克風' }), ...S.micItems.map(i => el('option', { value: i.itemValue, textContent: i.itemName }))); $('obsMic').value = S.micVal;
    $('scenes').replaceChildren(...S.sceneNames.map(n => el('button', { className: 'btn ghost sm', textContent: n, onclick: () => obs.call('SetCurrentProgramScene', { sceneName: n }).catch(e => say('mapMsg', e.message, true)) }))); guide(); final();
  }
  function paint(k) {
    const m = S.map[k]; let lv, t;
    if (!m.value) { lv = 'red'; t = '找不到裝置，請選擇'; } else if (m.pic === undefined) { lv = 'idle'; t = '正在讀取 OBS 畫面…'; } else if (m.pic === 'none') { lv = 'red'; t = 'OBS 沒有收到畫面，可能被其他程式占用'; } else if (m.pic !== 'ok') { lv = 'red'; t = m.pic === 'black' ? '畫面全黑' : '畫面只有單一顏色，可能沒有訊號'; }
    else if (!m.ok) { lv = 'yellow'; t = C.sameModel(S.items, m.value).length > 1 ? '有同型號的攝影機，請比對畫面後勾選' : '請比對畫面後勾選'; } else { lv = 'green'; t = '正確'; }
    m.level = lv; m.text = t; m.box.className = 'slot ' + lv; m.head.replaceChildren(tag(lv, lv === 'yellow' ? '請確認' : lv === 'idle' ? '讀取中' : '')); m.msg.textContent = t; m.okBox.checked = m.ok; m.okBox.disabled = m.pic !== 'ok'; final();
  }
  const swap = (k, v) => run('mapMsg', '更換裝置', async () => {
    const o = S.present.find(x => x !== k && v && S.map[x].value === v), prev = S.map[k].value, pr = S.map[k].res, keys = [k];
    S.map[k] = { ...S.map[k], value: v, res: o ? S.map[o].res : S.map[k].res, ok: false, pic: undefined }; if (o) { S.map[o] = { ...S.map[o], value: prev, res: pr, ok: false, pic: undefined }; keys.push(o); }
    try { await apply(keys); } finally { drawMaps(); }
  });
  let polling = false;
  setInterval(async () => {
    if (S.step !== 6 || !obs.ready || S.busy || polling) return; polling = true;
    try { for (const k of S.present) { const m = S.map[k]; if (!m.value) continue; const live = await obs.size(slot(k)).catch(() => ''), d = live ? await obs.shot(slot(k).name) : ''; if (S.map[k] !== m || S.busy) break;
      if (!d) { m.pic = 'none'; m.shot = ''; m.img.removeAttribute('src'); } else { const im = new Image(); im.src = d; await im.decode(); m.pic = look(im); m.shot = d; m.img.src = d; } if (m.pic !== 'ok') m.ok = false; paint(k); } } catch (e) { /* 下一輪再試 */ } finally { polling = false; }
  }, 1500);
  let oh = 0;
  obs.on.InputVolumeMeters = d => { if (S.step !== 6) return; const i = d.inputs.find(x => x.inputName === C.MIC), p = i ? Math.max(0, ...i.inputLevelsMul.map(c => c[1] || 0)) : 0; oh = Math.max(p, oh * .8); setMeter($('obsMeter'), oh);
    S.obsPeak = Math.max(p, S.obsPeak); const j = C.judgeMic(Math.min(1, S.obsPeak / Math.min(1, S.micMul || 1))); if (S.micVal && j.level === 'green' && S.obsMic.level !== 'green') { S.obsMic = { level: 'green', text: 'OBS 已收到聲音，音量正常' }; final(); } };
  obs.on.InputMuteStateChanged = d => { if (d.inputName === C.MIC && d.inputMuted && S.step === 6) { S.obsPeak = 0; S.obsMic = { level: 'red', text: '麥克風在 OBS 被靜音，請解除後對麥克風說話' }; final(); } else if (d.inputName === C.MIC && S.step === 6) { S.obsPeak = 0; S.obsMic = { level: 'idle', text: '請對麥克風說話' }; final(); } };
  function final() {
    $('obsMicRes').className = 'note ' + S.obsMic.level; $('obsMicRes').textContent = S.obsMic.text;
    const L = S.present.map(k => [S.map[k].level || 'idle', slot(k).name, S.map[k].text || '']); L.push([S.obsMic.level, '麥克風', S.obsMic.text]);
    S.done = L.every(l => l[0] === 'green'); L.push([S.done ? 'green' : 'red', '結果', S.done ? '可以開始。請再完成下方的人工確認。' : '還有項目沒有通過，先不要開始']);
    $('final').replaceChildren(...L.map(l => row(...l))); $('save').disabled = !S.done;
  }
  function guide() {
    const T = { yt: ['YouTube 直播', ['第一次使用：OBS「設定」→「串流」選 YouTube，並登入帳號或貼上串流金鑰。', '按「開始串流」，再到 YouTube 工作室確認有畫面和聲音。']], rec: ['錄影', ['按「開始錄製」，先錄十秒並播放，確認有畫面和聲音。', '確認存檔磁碟有足夠空間。']], zoom: ['Zoom', ['在 OBS 按「啟動虛擬攝影機」。', 'Zoom 的攝影機選「OBS Virtual Camera」。', 'Zoom 的麥克風選工作電腦的麥克風，並確認沒有靜音。虛擬攝影機不含聲音。']], teams: ['Teams', ['在 OBS 按「啟動虛擬攝影機」，再開啟 Teams。', '「設定」→「裝置」的相機選「OBS Virtual Camera」。', '麥克風選工作電腦的麥克風，並確認沒有靜音。虛擬攝影機不含聲音。']] };
    $('guide').replaceChildren(...[...S.uses].filter(u => T[u]).flatMap(u => [el('h3', { textContent: T[u][0] + '：人工確認' }), ...T[u][1].map(x => el('label', { className: 'chk' }, el('input', { type: 'checkbox' }), el('span', { textContent: x })))]));
  }
  async function download() {
    const cams = {}; for (const k of S.present) cams[k] = { value: S.map[k].value, res: S.map[k].res };
    const name = S.imported.name, json = C.collectionJson({ name, cams, mic: S.micVal, micMul: S.micMul || 1, scenes: C.layout(S.opt) });
    const note = ['直播檢查台 設定檔', '', '只適用於產生這份檔案的電腦。更換 USB 孔後，請回到檢查台重新對應。', '', '匯入場景：OBS「場景集合」→「匯入」，選「場景集合.json」。', '匯入設定：OBS「設定檔」→「匯入」，選「設定檔」資料夾。', '', '不含串流金鑰，匯入後請在 OBS 重新登入 YouTube 或貼上金鑰。', '產生版本：' + VERSION].join('\r\n');
    const u = URL.createObjectURL(new Blob([C.zip([{ name: '場景集合.json', text: JSON.stringify(json, null, 2) }, { name: '設定檔/basic.ini', text: C.profileIni(C.BASE, S.opt.w, S.opt.h) }, { name: '匯入說明.txt', text: '\ufeff' + note }])], { type: 'application/zip' }));
    el('a', { href: u, download: 'OBS設定檔.zip' }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
  }

  /* 啟動 */
  $('ver').textContent = VERSION;
  $('uses').append(...Object.entries(USES).map(([k, t]) => el('label', {}, el('input', { type: 'checkbox', checked: S.uses.has(k), onchange: e => { e.target.checked ? S.uses.add(k) : S.uses.delete(k); store.put({ uses: [...S.uses] }); } }), t)));
  const fs = v => { document.documentElement.dataset.fs = v; $('fs').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-pressed', b.dataset.v === v); }); store.put({ fs: v }); };
  $('fs').onclick = e => e.target.dataset.v && fs(e.target.dataset.v); fs(saved.fs || 'm');
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(+b.dataset.go));
  $('manual').onchange = drawPrep; $('openCams').onclick = () => openCams(true); $('front').onclick = useFront; $('skipRest').onclick = skipRest; $('stopCams').onclick = () => { S.closed = true; stopAll(); notice('n2', 'cam', ''); say('camMsg', '鏡頭已關閉。'); };
  $('openMic').onclick = () => openMic(undefined, true); $('micSel').onchange = e => openMic(e.target.value, true); $('talk').onclick = talk;
  $('release').onclick = () => { if (!lights()) return; const keep = S.slots.map(s => [s.level, s.text, s.ok]); S.slots.forEach(stop); stopMic(); S.slots.forEach((s, i) => { [s.level, s.text, s.ok] = keep[i]; }); toConnect(false); };
  $('goRemap').onclick = () => { S.slots.forEach(stop); stopMic(); toConnect(true); }; $('back5').onclick = () => { S.slots.forEach(judge); go(S.remap ? 1 : 2); };
  $('conn').onsubmit = connect; $('doImport').onclick = doImport; $('doRemap').onclick = doRemap; $('save').onclick = download;
  $('rescan').onclick = () => run('mapMsg', '重新偵測裝置', async () => { S.isNew = false; await load(detect, false); });
  $('obsMic').onchange = e => run('mapMsg', '更換麥克風', async () => { S.micVal = e.target.value; await obs.setMic(S.micVal, S.micMul); S.obsPeak = 0; S.obsMic = { level: 'idle', text: S.micVal ? '請對麥克風說話' : '請選擇麥克風' }; final(); });
  $('clear').onclick = () => { try { localStorage.removeItem(STORE); } catch (e) { /* 略過 */ } S.slots.forEach(s => { s.snap = ''; }); $('clear').textContent = '已清除'; };
  let dc; if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', () => { clearTimeout(dc); dc = setTimeout(() => {
    if (S.step === 2 && !S.closed && !['later', 'blocked', 'dismissed', 'windows'].includes(blocked.cam) && free().length) openCams(false, true);
    if (S.step === 3 && !micStream && blocked.mic === 'missing') openMic();
  }, 900); });
  addEventListener('hashchange', readHash); addEventListener('beforeunload', e => { if (S.busy) e.preventDefault(); });
  drawPrep(); readHash(); drawCams(); go(1);
})();
