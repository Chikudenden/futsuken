/* =========================================================
   Futsuken Study Suite — shared.js (v2.2)
   全5アプリ共通エンジン（OS既定まかせモード / 同期再生化 /
   voiceURI完全一致 / onvoiceschanged再描画 / 聴き比べ診断 /
   設定同期 / 誤取込ガード / オフラインキャッシュ /
   折りたたみ管理パネル / 弱点インボックス / 統合バックアップ）
   ========================================================= */
(() => {
'use strict';

const SUITE_VER = 'v2.2';
const OS_DEFAULT_URI = '__os_default__';

const KEYS = Object.freeze({
  STUDY: 'futsuken_study_app_v1',
  READING: 'futsuken_reading_app_v1',
  GRAMMAR: 'futsuken_grammar_app_v1',
  EXAM: 'futsuken_exam_app_v1',
  SPEAKING: 'futsuken_speaking_app_v1',
  PREFS: 'futsuken_ui_prefs_v1',
  INBOX: 'futsuken_weak_inbox_v1',
  CACHE_PREFIX: 'futsuken_remote_cache_v1_'
});

const APPS = Object.freeze({
  STUDY: 'index.html',
  READING: 'reading.html',
  GRAMMAR: 'grammar.html',
  EXAM: 'exam.html',
  SPEAKING: 'speaking.html'
});

const GRADES = Object.freeze(['5級', '4級', '3級', '準2級', '2級', '準1級', '1級']);
const RATES = Object.freeze([1.0, 0.75, 0.5]);
const ACCENTS = Object.freeze(['é', 'è', 'ê', 'à', 'ç', 'ù', 'ô', 'ï', 'œ']);

/* ---------- 1. 基本ユーティリティ ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const fmtRate = (r) => `${Number(r).toFixed(Number(r) === 0.75 ? 2 : 1)}x`;
const fmtClock = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const fmtYMD = (y, mZero, d) => `${y}-${String(mZero + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const todayStr = () => { const d = new Date(); return fmtYMD(d.getFullYear(), d.getMonth(), d.getDate()); };
const diffDays = (fromYMD, toYMD) => (
  !fromYMD || !toYMD
    ? null
    : Math.ceil((new Date(`${toYMD}T00:00:00`) - new Date(`${fromYMD}T00:00:00`)) / 86400000)
);
const waitMs = (ms) => new Promise(r => setTimeout(r, ms));

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const normText = (s) => String(s || '')
  .normalize('NFC')
  .replace(/[’‘`´]/g, "'")
  .replace(/\s*'\s*/g, "'")
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/\s*[.?!。！？]+$/g, '')
  .trim()
  .toLowerCase();

const normNum = (s) => String(s || '')
  .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
  .replace(/[^0-9.,]/g, '')
  .trim();

function readLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function writeLS(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); return true; }
  catch { showToast('保存容量エラー：バックアップをおすすめします'); return false; }
}

function downloadJson(filename, dataObj) {
  const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let toastTimer = null;
function showToast(msg, ms = 2400) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function buildHref(appFile, paramsObj = {}) {
  const sp = new URLSearchParams();
  Object.entries(paramsObj).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') sp.set(k, String(v));
  });
  if (!sp.has('from')) {
    const selfFile = location.pathname.split('/').pop();
    sp.set('from', selfFile && selfFile.endsWith('.html') ? selfFile : './');
  }
  let baseDir = location.href.split(/[?#]/)[0];
  if (!baseDir.endsWith('/')) {
    const lastSeg = baseDir.split('/').pop() || '';
    baseDir = lastSeg.includes('.') ? baseDir.replace(/[^/]*$/, '') : `${baseDir}/`;
  }
  const qs = sp.toString();
  return qs ? `${baseDir}${appFile}?${qs}` : `${baseDir}${appFile}`;
}

function initBackLink(elId = 'back-link') {
  const from = new URLSearchParams(location.search).get('from');
  const el = document.getElementById(elId);
  if (from && el) el.href = from;
}

/* ---------- 2. 共通UI設定（速度・カナ・音声URI） ---------- */
function loadPrefs() {
  const p = readLS(KEYS.PREFS, {}) || {};
  return {
    rate: RATES.includes(Number(p.rate)) ? Number(p.rate) : 1.0,
    showKana: typeof p.showKana === 'boolean' ? p.showKana : true,
    voiceURI: typeof p.voiceURI === 'string' ? p.voiceURI : ''
  };
}

function savePrefs(partial) {
  const cur = loadPrefs();
  const next = {
    rate: RATES.includes(Number(partial.rate)) ? Number(partial.rate) : cur.rate,
    showKana: typeof partial.showKana === 'boolean' ? partial.showKana : cur.showKana,
    voiceURI: typeof partial.voiceURI === 'string' ? partial.voiceURI : cur.voiceURI
  };
  writeLS(KEYS.PREFS, next);
  speech.pickVoices();
  return next;
}

function cycleRate(curRate) {
  const next = RATES[(RATES.indexOf(Number(curRate)) + 1) % RATES.length];
  savePrefs({ rate: next });
  return next;
}

function onPrefsSync(cb) {
  window.addEventListener('pageshow', () => { speech.pickVoices(); cb(loadPrefs()); });
  window.addEventListener('storage', (ev) => {
    if (ev.key === KEYS.PREFS) { speech.pickVoices(); cb(loadPrefs()); }
  });
}

/* ---------- 3. 統一音声エンジン（v2.2：OS既定まかせ / 同期再生 / 診断） ---------- */
let playToken = 0;
let lastVoiceSig = '';
const voiceListeners = [];
const voiceCache = { fr: null, ja: null, frList: [], jaList: [], isOsDefault: false };
const voiceTag = (v) => `${v.name || ''} ${v.voiceURI || ''}`;
const voiceKey = (v) => v.voiceURI || `${v.name}::${v.lang}`;

const voiceQualityLabel = (v) => {
  const t = voiceTag(v);
  if (/premium|プレミアム/i.test(t)) return 'プレミアム';
  if (/enhanced|拡張/i.test(t)) return '拡張';
  if (/siri/i.test(t)) return 'Siri';
  return '標準';
};

function findBestAudrey(frList) {
  return (
    frList.find(v => /audrey/i.test(voiceTag(v)) && /premium|プレミアム/i.test(voiceTag(v))) ||
    frList.find(v => /audrey/i.test(voiceTag(v)) && /enhanced|拡張/i.test(voiceTag(v))) ||
    frList.find(v => /audrey/i.test(voiceTag(v))) ||
    null
  );
}

function selectFromLiveList(list) {
  const frList = list.filter(v => /^fr(-|_)?/i.test(v.lang));
  const jaList = list.filter(v => /^ja(-|_)?/i.test(v.lang));

  const rankFr = (v) => {
    const t = voiceTag(v);
    let score = 0;
    if (/audrey/i.test(t)) score += 100;
    if (/premium|プレミアム/i.test(t)) score += 50;
    else if (/enhanced|拡張/i.test(t)) score += 30;
    if (/fr(-|_)FR/i.test(v.lang)) score += 10;
    if (v.localService) score += 2;
    return -score;
  };
  frList.sort((a, b) => rankFr(a) - rankFr(b));

  const { voiceURI } = loadPrefs();
  const isOsDefault = voiceURI === OS_DEFAULT_URI;

  let fr = null;
  if (!isOsDefault) {
    // voiceURI 完全一致のみを優先（同名音声の衝突を防止）
    const manual = voiceURI
      ? (frList.find(v => voiceKey(v) === voiceURI || v.voiceURI === voiceURI) || null)
      : null;

    fr =
      manual ||
      findBestAudrey(frList) ||
      frList.find(v => /premium|プレミアム|enhanced|拡張/i.test(voiceTag(v)) && /fr(-|_)FR/i.test(v.lang)) ||
      frList.find(v => /fr(-|_)FR/i.test(v.lang)) ||
      frList[0] || null;
  }

  const ja =
    jaList.find(v => /premium|プレミアム|enhanced|拡張/i.test(voiceTag(v))) ||
    jaList.find(v => /kyoko|o-ren|hattori/i.test(v.name)) ||
    jaList[0] || null;

  return { fr, ja, frList, jaList, isOsDefault };
}

function notifyVoiceListeners() {
  voiceListeners.forEach(fn => { try { fn(); } catch {} });
}

function safeCancelSynthesis() {
  if (!('speechSynthesis' in window)) return false;
  try {
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      speechSynthesis.cancel();
      return true;
    }
  } catch {}
  return false;
}

const speech = {
  pickVoices(notifyIfChanged = false) {
    if (!('speechSynthesis' in window)) return voiceCache;
    const list = speechSynthesis.getVoices() || [];
    if (!list.length) return voiceCache;
    const sel = selectFromLiveList(list);
    voiceCache.fr = sel.fr;
    voiceCache.ja = sel.ja;
    voiceCache.frList = sel.frList;
    voiceCache.jaList = sel.jaList;
    voiceCache.isOsDefault = sel.isOsDefault;

    const sig = sel.frList.map(v => `${v.voiceURI}|${v.name}|${v.lang}`).join(';');
    if (notifyIfChanged && sig !== lastVoiceSig) {
      lastVoiceSig = sig;
      notifyVoiceListeners();
    } else if (!lastVoiceSig) {
      lastVoiceSig = sig;
    }
    return voiceCache;
  },

  resolveLiveVoice(lang = 'fr-FR') {
    if (!('speechSynthesis' in window)) return { voice: null, isOsDefault: false };
    const list = speechSynthesis.getVoices() || [];
    if (!list.length) {
      return {
        voice: lang.startsWith('fr') ? voiceCache.fr : voiceCache.ja,
        isOsDefault: lang.startsWith('fr') ? voiceCache.isOsDefault : false
      };
    }
    const sel = selectFromLiveList(list);
    voiceCache.fr = sel.fr;
    voiceCache.ja = sel.ja;
    voiceCache.frList = sel.frList;
    voiceCache.jaList = sel.jaList;
    voiceCache.isOsDefault = sel.isOsDefault;
    return {
      voice: lang.startsWith('fr') ? sel.fr : sel.ja,
      isOsDefault: lang.startsWith('fr') ? sel.isOsDefault : false
    };
  },

  getFrVoice() { this.pickVoices(); return voiceCache.fr; },
  getFrVoices() { this.pickVoices(); return voiceCache.frList; },
  getToken() { return playToken; },

  stop() {
    playToken++;
    safeCancelSynthesis();
    return playToken;
  },

  /* 同期・非同期の両対応発話コア（opts.sync=true時はタップ直後に同期speak実行） */
  speakOnce(text, lang = 'fr-FR', rate = 1.0, token = playToken, opts = {}) {
    if (!text || !('speechSynthesis' in window) || token !== playToken) {
      return Promise.resolve();
    }

    const runSpeak = () => new Promise(resolve => {
      if (token !== playToken) { resolve(); return; }
      let settled = false;
      const done = () => { if (!settled) { settled = true; clearTimeout(wd); resolve(); } };
      const u = new SpeechSynthesisUtterance(String(text));
      u.rate = rate;

      if (opts.forceOsDefault) {
        // テストA / OS既定まかせ：u.voice を一切指定せず lang のみ渡す
        u.lang = lang;
      } else if (opts.forceVoice) {
        // テストB：指定インスタンスを直接セット（lang は必ず voice より前に揃える）
        u.lang = opts.forceVoice.lang || lang;
        u.voice = opts.forceVoice;
      } else {
        const resolved = this.resolveLiveVoice(lang);
        if (resolved.isOsDefault || !resolved.voice) {
          u.lang = lang;
        } else {
          u.lang = resolved.voice.lang || lang;
          u.voice = resolved.voice;
        }
      }

      u.onend = done;
      u.onerror = done;
      const maxMs = Math.max(5000, Math.min(40000, Math.round((String(text).length * 180) / Math.max(0.45, rate)) + 3200));
      const wd = setTimeout(() => { safeCancelSynthesis(); done(); }, maxMs);

      try {
        speechSynthesis.speak(u);
        if (speechSynthesis.paused) speechSynthesis.resume();
      } catch { done(); }
    });

    if (opts.sync) {
      // 単発再生：User Gesture コンテキストを切らさないよう待機せず同期発火
      return runSpeak();
    }

    // 連続再生（ラジオ・全文読み上げ等）：再生中のときだけ短く待機して切替
    const hadActive = safeCancelSynthesis();
    return hadActive ? waitMs(60).then(runSpeak) : runSpeak();
  },

  speak(text, lang = 'fr-FR', rate = null, opts = {}) {
    const r = rate ?? (lang.startsWith('fr') ? loadPrefs().rate : 1.0);
    const tok = this.stop();
    return this.speakOnce(text, lang, r, tok, { ...opts, sync: true });
  },

  async speakRepeat(text, times = 2, lang = 'fr-FR', rate = null, gapMs = 1100) {
    const r = rate ?? (lang.startsWith('fr') ? loadPrefs().rate : 1.0);
    const tok = this.stop();
    for (let i = 0; i < times; i++) {
      if (tok !== playToken) break;
      await this.speakOnce(text, lang, r, tok, { sync: i === 0 });
      if (i < times - 1 && tok === playToken) await waitMs(gapMs);
    }
  },

  renderVoiceCard(opts = {}) {
    this.pickVoices();
    const prefs = loadPrefs();
    const cur = voiceCache.fr;
    const isOsDef = prefs.voiceURI === OS_DEFAULT_URI;
    const audrey = findBestAudrey(voiceCache.frList);

    const curLabel = isOsDef
      ? 'OS既定まかせ（u.voice未指定・iPhone本体設定に委譲）'
      : cur
        ? `${cur.name} [${voiceQualityLabel(cur)} / ${cur.lang}]`
        : '未取得（音声一覧を再取得を押してください）';

    const hasAudreyPrem = voiceCache.frList.some(v => /audrey/i.test(voiceTag(v)) && /premium|プレミアム/i.test(voiceTag(v)));
    const extraBtn = opts.extraBtnHtml || '';

    return `
      <div class="card">
        <div class="card-title">
          <span>読み上げ音声設定（全5アプリ共通）</span>
          <span class="badge badge-gray">${SUITE_VER}</span>
        </div>
        <div class="field">
          <label class="field-label" for="fk-set-voice">使用するフランス語音声</label>
          <select class="select" id="fk-set-voice">
            <option value="" ${!prefs.voiceURI ? 'selected' : ''}>自動（Audrey プレミアム最優先）</option>
            <option value="${OS_DEFAULT_URI}" ${isOsDef ? 'selected' : ''}>OS既定まかせ（u.voice未指定・iPhone本体設定を優先）</option>
            ${voiceCache.frList.map(v => {
              const val = voiceKey(v);
              const sel = prefs.voiceURI === val || prefs.voiceURI === v.voiceURI;
              return `<option value="${esc(val)}" ${sel ? 'selected' : ''}>${esc(v.name)} [${voiceQualityLabel(v)}] (${esc(v.lang)})</option>`;
            }).join('')}
          </select>
        </div>
        <div class="muted" style="margin-bottom:8px;">現在の適用モード：<strong>${esc(curLabel)}</strong></div>

        ${!hasAudreyPrem && voiceCache.frList.length ? `
          <div class="hint-box" style="margin:0 0 10px;">
            💡 ブラウザの一覧に <strong>Audrey（プレミアム）</strong> が見えていません。下の「テストA（OS既定まかせ）」でプレミアム音声が鳴る場合は、上のプルダウンを <strong>「OS既定まかせ」</strong> に切り替えてお使いください。
          </div>
        ` : ''}

        <div class="grid-2" style="margin-bottom:8px;">
          <button class="btn btn-primary btn-sm" data-fk="test-os">🔊 テストA：OS既定 (1.0x)</button>
          <button class="btn btn-soft btn-sm" data-fk="test-audrey">🔊 テストB：Audrey直接 (1.0x)</button>
        </div>
        <div class="grid-2">
          <button class="btn btn-sm" data-fk="test-current">▶ 現在の設定で再生</button>
          <button class="btn btn-sm" data-fk="refresh-voices">🔄 音声一覧を再取得</button>
        </div>
        ${extraBtn ? `<div style="margin-top:8px;">${extraBtn}</div>` : ''}

        <details style="margin-top:10px;">
          <summary class="muted" style="cursor:pointer;font-weight:600;">🔍 音声の診断情報を見る（検出 ${voiceCache.frList.length}件）</summary>
          <div style="margin-top:6px;font-size:12px;color:var(--muted);max-height:200px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:8px;background:var(--bg);">
            <div style="margin-bottom:4px;"><strong>エンジン：</strong><code>shared.js ${SUITE_VER}</code></div>
            <div style="margin-bottom:4px;"><strong>保存設定：</strong><code>${esc(prefs.voiceURI || '(自動)')}</code></div>
            <div style="margin-bottom:4px;"><strong>適用URI：</strong><code>${esc(isOsDef ? '(u.voice未指定 / lang=fr-FR)' : (cur ? cur.voiceURI : 'なし'))}</code></div>
            <div style="margin-bottom:6px;"><strong>Audrey候補：</strong><code>${esc(audrey ? `${audrey.name} | ${audrey.voiceURI}` : '未検出')}</code></div>
            ${voiceCache.frList.map(v => `
              <div style="padding:4px 0;border-top:1px solid var(--border);">
                <strong>${esc(v.name)}</strong> [${voiceQualityLabel(v)}] (${esc(v.lang)} / local:${v.localService ? 'Y' : 'N'} / def:${v.default ? 'Y' : 'N'})<br>
                <code>${esc(v.voiceURI)}</code>
              </div>
            `).join('') || '<div>フランス語音声が未検出です</div>'}
          </div>
        </details>
      </div>
    `;
  },

  bindVoiceSettings(onChanged) {
    if (typeof onChanged === 'function' && !voiceListeners.includes(onChanged)) {
      voiceListeners.push(onChanged);
    }
    if (this._boundEvents) return;
    this._boundEvents = true;

    document.addEventListener('change', (ev) => {
      if (ev.target && ev.target.id === 'fk-set-voice') {
        const val = ev.target.value;
        savePrefs({ voiceURI: val });
        if (val === OS_DEFAULT_URI) {
          showToast('音声を「OS既定まかせ」に変更しました');
        } else {
          const cur = this.getFrVoice();
          showToast(cur ? `音声を ${cur.name} [${voiceQualityLabel(cur)}] に変更しました` : '音声設定を保存しました');
        }
        notifyVoiceListeners();
      }
    });

    document.addEventListener('click', (ev) => {
      const el = ev.target.closest('[data-fk]');
      if (!el) return;
      const act = el.dataset.fk;
      const sample = "Bonjour ! Je m'appelle Audrey. Bon courage pour vos études !";

      if (act === 'test-os') {
        showToast('テストA：OS既定まかせ（u.voice未指定・1.0x）');
        this.speak(sample, 'fr-FR', 1.0, { forceOsDefault: true });
      } else if (act === 'test-audrey') {
        this.pickVoices();
        const audrey = findBestAudrey(voiceCache.frList);
        if (!audrey) {
          showToast('一覧にAudreyが見つかりません（診断情報を確認）');
          return;
        }
        showToast(`テストB：${audrey.name} [${voiceQualityLabel(audrey)}] 直接指定`);
        this.speak(sample, audrey.lang || 'fr-FR', 1.0, { forceVoice: audrey });
      } else if (act === 'test-current' || act === 'test-voice') {
        this.pickVoices();
        const label = voiceCache.isOsDefault
          ? 'OS既定まかせ'
          : (voiceCache.fr ? `${voiceCache.fr.name} [${voiceQualityLabel(voiceCache.fr)}]` : '既定音声');
        showToast(`現在設定で再生：${label}`);
        this.speak(sample, 'fr-FR', loadPrefs().rate);
      } else if (act === 'refresh-voices') {
        this.pickVoices(false);
        showToast(`フランス語音声を ${this.getFrVoices().length} 件検出しました`);
        notifyVoiceListeners();
      }
    });
  }
};

// 起動時遅延ポーリング＋onvoiceschangedで自動再描画
if ('speechSynthesis' in window) {
  speech.pickVoices(false);
  let tries = 0;
  const poll = setInterval(() => {
    speech.pickVoices(true);
    if (voiceCache.frList.length || ++tries >= 8) clearInterval(poll);
  }, 400);
  speechSynthesis.onvoiceschanged = () => speech.pickVoices(true);
}

/* ---------- 4. 折りたたみ式・手動取込データ管理UI（共通ヘルパー） ---------- */
function renderCustomManager({ items, unitLabel = '件', deleteAct = 'del-custom', exportAct = '', clearAct = '' }) {
  if (!Array.isArray(items) || !items.length) return '';
  const groups = new Map();
  items.forEach(it => {
    const g = String(it.grade || 'その他');
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(it);
  });
  const summaryBadges = [...groups.entries()]
    .map(([g, arr]) => `${esc(g)} ${arr.length}`)
    .join(' ／ ');

  return `
    <details style="margin-top:12px;border:1px solid var(--border);border-radius:10px;padding:9px 11px;background:var(--bg);">
      <summary style="cursor:pointer;font-size:13.5px;font-weight:700;color:var(--text);">
        端末内（手動取込）の一覧を管理（計 ${items.length}${esc(unitLabel)}）
        <div class="muted" style="font-weight:500;margin-top:2px;">${summaryBadges}</div>
      </summary>
      ${(exportAct || clearAct) ? `
        <div class="grid-2" style="margin:10px 0 8px;">
          ${exportAct ? `<button class="btn btn-soft btn-sm" data-act="${esc(exportAct)}">⬇ JSON書き出し</button>` : '<span></span>'}
          ${clearAct ? `<button class="btn btn-danger btn-sm" data-act="${esc(clearAct)}">🗑 すべて削除</button>` : '<span></span>'}
        </div>
      ` : ''}
      <div style="max-height:260px;overflow-y:auto;background:#fff;border:1px solid var(--border);border-radius:9px;padding:4px 10px;margin-top:8px;">
        ${[...groups.entries()].map(([g, arr]) => `
          <div style="font-size:12px;font-weight:800;color:var(--blue-dark);padding:8px 0 4px;border-bottom:1px solid var(--border);">${esc(g)}（${arr.length}${esc(unitLabel)}）</div>
          ${arr.map(x => `
            <div class="between" style="padding:7px 0;border-bottom:1px solid var(--border);">
              <span style="font-size:13px;font-weight:600;min-width:0;flex:1;">${esc(x.title)}</span>
              <button class="btn btn-sm btn-danger" data-act="${esc(deleteAct)}" data-id="${esc(x.id)}">削除</button>
            </div>
          `).join('')}
        `).join('')}
      </div>
    </details>
  `;
}

/* ---------- 5. オフライン耐性つき外部JSONローダー ---------- */
async function loadRemoteJsonFiles(fileDefs, normalizer) {
  const items = [];
  const status = {};
  await Promise.all(fileDefs.map(async (def) => {
    const file = typeof def === 'string' ? def : def.file;
    const cacheKey = `${KEYS.CACHE_PREFIX}${file}`;
    try {
      const res = await fetch(`./${file}`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const arr = Array.isArray(data) ? data : [data];
      const valid = arr.map((x, i) => normalizer(x, i)).filter(Boolean);
      items.push(...valid);
      writeLS(cacheKey, { savedAt: todayStr(), data: arr });
      status[file] = `✓ 自動読込（${valid.length}件）`;
    } catch {
      const cached = readLS(cacheKey, null);
      if (cached && Array.isArray(cached.data)) {
        const valid = cached.data.map((x, i) => normalizer(x, i)).filter(Boolean);
        items.push(...valid);
        status[file] = `✈ オフラインキャッシュ（${valid.length}件）`;
      } else {
        status[file] = '未配置';
      }
    }
  }));
  return { items, status };
}

/* ---------- 6. 厳密JSONパーサー＆6種データ誤取込ガード ---------- */
function extractJsonString(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return '';
  const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1].trim() : txt;
  try { JSON.parse(candidate); return candidate; } catch {}

  const sArr = candidate.indexOf('[');
  const sObj = candidate.indexOf('{');
  const start = (sArr !== -1 && (sObj === -1 || sArr < sObj)) ? sArr : sObj;
  if (start === -1) return '';

  const openCh = candidate[start];
  const closeCh = openCh === '[' ? ']' : '}';
  let depth = 0, inStr = false, escaped = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === openCh) depth++;
      else if (ch === closeCh && --depth === 0) return candidate.slice(start, i + 1);
    }
  }
  const fallbackEnd = candidate.lastIndexOf(closeCh);
  return fallbackEnd > start ? candidate.slice(start, fallbackEnd + 1) : '';
}

function detectJsonType(parsed) {
  if (!parsed || typeof parsed !== 'object') return 'unknown';
  if (!Array.isArray(parsed)) {
    if (parsed.format === 'futsuken_suite_backup_v1' && parsed.stores) return 'suite_backup';
    if (Array.isArray(parsed.lessons) && ('targetGrade' in parsed || 'studyDates' in parsed)) return 'study_backup';
  }
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const objs = arr.filter(x => x && typeof x === 'object');
  if (!objs.length) return 'unknown';

  if (objs.some(x => Array.isArray(x.sections) || typeof x.writtenMin === 'number' || typeof x.passScore === 'number')) return 'exam';
  if (objs.some(x => Array.isArray(x.sentences) || Array.isArray(x.vocab))) return 'reading';
  if (objs.some(x => Array.isArray(x.cards) || (x.mode && (x.mode === 'instant' || x.mode === 'consecutive' || x.mode === 'presentation')) || (x.scriptFr && x.topicJa))) return 'speaking';
  if (objs.some(x => Array.isArray(x.tables) || (x.category && !x.lecture && !Array.isArray(x.questions) && !Array.isArray(x.sentences)))) return 'grammar';
  if (objs.some(x => x.lecture || (Array.isArray(x.examples) && x.examples.length) || (x.code && Array.isArray(x.questions)))) return 'study';
  return 'unknown';
}

const APP_GUIDE_LABEL = Object.freeze({
  suite_backup: '「全アプリ統合バックアップ」ファイルです。学習ノートの ⚙ ＞「⬆ 復元」から読み込んでください',
  study_backup: '「学習ノート バックアップ」ファイルです。学習ノートの ⚙ ＞「⬆ 復元」から読み込んでください',
  study: '「仏検 学習ノート（index.html）」用のレッスンJSONです。学習ノートの ⚙ から取り込んでください',
  reading: '「長文リーダー（reading.html）」用のJSONです。長文リーダーの ⚙ から取り込んでください',
  grammar: '「文法図鑑（grammar.html）」用のJSONです。文法図鑑の ⚙ から取り込んでください',
  exam: '「模擬試験センター（exam.html）」用のJSONです。模擬試験センターの ⚙ から取り込んでください',
  speaking: '「口述・瞬間仏作文トレーナー（speaking.html）」用のJSONです。speaking.html の ⚙ から取り込んでください'
});

function parseJsonInput(rawText, expectedType) {
  const jsonStr = extractJsonString(rawText);
  if (!jsonStr) return { ok: false, msg: '有効なJSON配列またはオブジェクトが見つかりません。' };

  let parsed;
  try { parsed = JSON.parse(jsonStr); }
  catch (e) { return { ok: false, msg: `JSON構文エラー：${e.message}` }; }

  const detected = detectJsonType(parsed);
  if (detected !== expectedType) {
    const guide = APP_GUIDE_LABEL[detected]
      || 'このアプリに対応したデータ形式ではありません。JSONの内容を確認してください';
    return { ok: false, msg: `⛔ 取り込みを中止しました：これは${guide}。`, detected };
  }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  return { ok: true, items, detected };
}

/* ---------- 7. カレンダー連携・弱点インボックス・ダッシュボード・バックアップ ---------- */
function markStudyToday() {
  const raw = readLS(KEYS.STUDY, null);
  if (!raw || typeof raw !== 'object') return;
  const td = todayStr();
  if (!Array.isArray(raw.studyDates)) raw.studyDates = [];
  if (!raw.studyDates.includes(td)) {
    raw.studyDates.push(td);
    writeLS(KEYS.STUDY, raw);
  }
}

function getInbox() {
  const list = readLS(KEYS.INBOX, []);
  return Array.isArray(list) ? list : [];
}

function pushToInbox(entries) {
  const list = getInbox();
  const existingIds = new Set(list.map(x => x.id));
  let added = 0;
  entries.forEach((item, i) => {
    if (!item || !item.fr) return;
    const id = String(item.id || `inb_${Date.now()}_${i}`);
    if (existingIds.has(id)) return;
    existingIds.add(id);
    list.unshift({
      id,
      source: String(item.source || '外部連携'),
      grade: String(item.grade || '5級'),
      label: String(item.label || ''),
      fr: String(item.fr).trim(),
      kana: String(item.kana || '').trim(),
      ja: String(item.ja || '').trim(),
      note: String(item.note || '').trim(),
      addedAt: todayStr()
    });
    added++;
  });
  if (list.length > 150) list.length = 150;
  writeLS(KEYS.INBOX, list);
  return added;
}

function removeFromInbox(id) {
  const list = getInbox().filter(x => x.id !== id);
  writeLS(KEYS.INBOX, list);
  return list;
}

function clearInbox() { writeLS(KEYS.INBOX, []); }

function getDashboardSummary() {
  const reading = readLS(KEYS.READING, {});
  const exam = readLS(KEYS.EXAM, {});
  const speaking = readLS(KEYS.SPEAKING, {});
  const inbox = getInbox();

  const readingDone = Array.isArray(reading.completedIds) ? reading.completedIds.length : 0;
  const examHist = Array.isArray(exam.history) ? exam.history : [];
  const lastExam = examHist[0] || null;
  const speakingDone = Number(speaking.totalSessions || 0);
  const speakingMastered = Array.isArray(speaking.masteredIds) ? speaking.masteredIds.length : 0;

  return {
    readingDone,
    examCount: examHist.length,
    lastExam,
    speakingDone,
    speakingMastered,
    inboxCount: inbox.length
  };
}

function exportSuiteBackup() {
  const payload = {
    format: 'futsuken_suite_backup_v1',
    exportedAt: todayStr(),
    stores: {
      study: readLS(KEYS.STUDY, null),
      reading: readLS(KEYS.READING, null),
      grammar: readLS(KEYS.GRAMMAR, null),
      exam: readLS(KEYS.EXAM, null),
      speaking: readLS(KEYS.SPEAKING, null),
      prefs: readLS(KEYS.PREFS, null),
      inbox: readLS(KEYS.INBOX, null)
    }
  };
  downloadJson(`futsuken_all_backup_${payload.exportedAt}.json`, payload);
  return payload.exportedAt;
}

function restoreSuiteBackup(parsed) {
  if (!parsed || typeof parsed !== 'object') return { ok: false, msg: '無効なバックアップファイルです' };
  if (parsed.format === 'futsuken_suite_backup_v1' && parsed.stores) {
    [
      ['study', KEYS.STUDY],
      ['reading', KEYS.READING],
      ['grammar', KEYS.GRAMMAR],
      ['exam', KEYS.EXAM],
      ['speaking', KEYS.SPEAKING],
      ['prefs', KEYS.PREFS],
      ['inbox', KEYS.INBOX]
    ].forEach(([k, lsKey]) => {
      if (parsed.stores[k] !== null && parsed.stores[k] !== undefined) writeLS(lsKey, parsed.stores[k]);
    });
    return { ok: true, mode: 'suite', msg: '全5アプリ＋共通設定を一括復元しました' };
  }
  if (Array.isArray(parsed.lessons)) {
    return { ok: true, mode: 'study_only', data: parsed, msg: '学習ノート単体バックアップから復元しました' };
  }
  return { ok: false, msg: '対応していないバックアップ形式です' };
}

window.FK = Object.freeze({
  SUITE_VER, OS_DEFAULT_URI, KEYS, APPS, GRADES, RATES, ACCENTS,
  esc, fmtRate, fmtClock, fmtYMD, todayStr, diffDays, waitMs, shuffle, normText, normNum,
  readLS, writeLS, downloadJson, showToast, buildHref, initBackLink,
  loadPrefs, savePrefs, cycleRate, onPrefsSync,
  speech, renderCustomManager, loadRemoteJsonFiles, parseJsonInput, detectJsonType,
  markStudyToday, getInbox, pushToInbox, removeFromInbox, clearInbox,
  getDashboardSummary, exportSuiteBackup, restoreSuiteBackup
});
})();