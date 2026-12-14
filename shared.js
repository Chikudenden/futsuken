/* =========================================================
   Futsuken Study Suite — shared.js (v2.0)
   全5アプリ共通エンジン（音声 / 設定同期 / 誤取込ガード /
   オフラインキャッシュ / 弱点インボックス / 統合バックアップ）
   ========================================================= */
(() => {
'use strict';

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

/* ---------- 3. 統一音声エンジン（Audrey プレミアム最優先・日仏両対応） ---------- */
let playToken = 0;
const voiceCache = { fr: null, ja: null, frList: [], jaList: [] };
const voiceTag = (v) => `${v.name || ''} ${v.voiceURI || ''}`;

const speech = {
  pickVoices() {
    if (!('speechSynthesis' in window)) return voiceCache;
    const list = speechSynthesis.getVoices() || [];
    if (!list.length) return voiceCache;

    const frList = list.filter(v => /^fr(-|_)?/i.test(v.lang));
    const jaList = list.filter(v => /^ja(-|_)?/i.test(v.lang));
    voiceCache.frList = frList;
    voiceCache.jaList = jaList;

    const { voiceURI } = loadPrefs();
    const manual = voiceURI
      ? frList.find(v => v.voiceURI === voiceURI || v.name === voiceURI)
      : null;

    voiceCache.fr =
      manual ||
      frList.find(v => /audrey/i.test(voiceTag(v)) && /premium|プレミアム/i.test(voiceTag(v))) ||
      frList.find(v => /audrey/i.test(voiceTag(v)) && /enhanced|拡張/i.test(voiceTag(v))) ||
      frList.find(v => /audrey/i.test(voiceTag(v))) ||
      frList.find(v => /premium|プレミアム|enhanced|拡張/i.test(voiceTag(v)) && /fr-FR/i.test(v.lang)) ||
      frList.find(v => /fr-FR/i.test(v.lang)) ||
      frList[0] || null;

    voiceCache.ja =
      jaList.find(v => /premium|プレミアム|enhanced|拡張/i.test(voiceTag(v))) ||
      jaList.find(v => /kyoko|o-ren|hattori/i.test(v.name)) ||
      jaList[0] || null;

    return voiceCache;
  },

  getFrVoice() { this.pickVoices(); return voiceCache.fr; },
  getFrVoices() { this.pickVoices(); return voiceCache.frList; },
  getToken() { return playToken; },

  stop() {
    playToken++;
    if ('speechSynthesis' in window) {
      try { speechSynthesis.cancel(); } catch {}
    }
    return playToken;
  },

  async speakOnce(text, lang = 'fr-FR', rate = 1.0, token = playToken) {
    if (!text || !('speechSynthesis' in window) || token !== playToken) return;
    this.pickVoices();
    try { speechSynthesis.cancel(); } catch {}
    await waitMs(70);
    if (token !== playToken) return;

    await new Promise(resolve => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; clearTimeout(wd); resolve(); } };
      const u = new SpeechSynthesisUtterance(String(text));
      u.lang = lang;
      u.rate = rate;
      const v = lang.startsWith('fr') ? voiceCache.fr : voiceCache.ja;
      if (v) { u.voice = v; if (v.lang) u.lang = v.lang; }
      u.onend = done;
      u.onerror = done;
      const maxMs = Math.max(5000, Math.min(40000, Math.round((String(text).length * 180) / Math.max(0.45, rate)) + 3200));
      const wd = setTimeout(() => { try { speechSynthesis.cancel(); } catch {} done(); }, maxMs);
      try {
        speechSynthesis.speak(u);
        if (speechSynthesis.paused) speechSynthesis.resume();
      } catch { done(); }
    });
  },

  async speak(text, lang = 'fr-FR', rate = null) {
    const r = rate ?? (lang.startsWith('fr') ? loadPrefs().rate : 1.0);
    const tok = this.stop();
    await this.speakOnce(text, lang, r, tok);
  },

  async speakRepeat(text, times = 2, lang = 'fr-FR', rate = null, gapMs = 1100) {
    const r = rate ?? (lang.startsWith('fr') ? loadPrefs().rate : 1.0);
    const tok = this.stop();
    for (let i = 0; i < times; i++) {
      if (tok !== playToken) break;
      await this.speakOnce(text, lang, r, tok);
      if (i < times - 1 && tok === playToken) await waitMs(gapMs);
    }
  },

  renderVoiceCard(opts = {}) {
    this.pickVoices();
    const prefs = loadPrefs();
    const cur = voiceCache.fr;
    const curLabel = cur ? `${cur.name} (${cur.lang})` : '未取得（音声テストか再取得を押してください）';
    const extraBtn = opts.extraBtnHtml || '';
    return `
      <div class="card">
        <div class="card-title">読み上げ音声設定（全5アプリ共通）</div>
        <div class="field">
          <label class="field-label" for="fk-set-voice">使用するフランス語音声（既定：Audrey プレミアム最優先）</label>
          <select class="select" id="fk-set-voice">
            <option value="" ${!prefs.voiceURI ? 'selected' : ''}>自動（Audrey プレミアム最優先）</option>
            ${voiceCache.frList.map(v => {
              const val = v.voiceURI || v.name;
              const sel = prefs.voiceURI === val || prefs.voiceURI === v.name;
              return `<option value="${esc(val)}" ${sel ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`;
            }).join('')}
          </select>
        </div>
        <div class="muted" style="margin-bottom:8px;">現在の適用音声：<strong>${esc(curLabel)}</strong></div>
        <div class="grid-2">
          <button class="btn btn-soft btn-sm" data-fk="test-voice">🔊 音声をテスト</button>
          <button class="btn btn-sm" data-fk="refresh-voices">🔄 音声一覧を再取得</button>
        </div>
        ${extraBtn ? `<div style="margin-top:8px;">${extraBtn}</div>` : ''}
      </div>
    `;
  },

  bindVoiceSettings(onChanged) {
    document.addEventListener('change', (ev) => {
      if (ev.target && ev.target.id === 'fk-set-voice') {
        savePrefs({ voiceURI: ev.target.value });
        const cur = this.getFrVoice();
        showToast(cur ? `音声を ${cur.name} に変更しました` : '音声設定を保存しました');
        if (onChanged) onChanged();
      }
    });
    document.addEventListener('click', async (ev) => {
      const el = ev.target.closest('[data-fk]');
      if (!el) return;
      if (el.dataset.fk === 'test-voice') {
        this.pickVoices();
        const cur = this.getFrVoice();
        showToast(`テスト再生：${cur ? cur.name : '既定音声'}`);
        await this.speak("Bonjour ! Je m'appelle Audrey. Bon courage pour vos études !", 'fr-FR');
        if (onChanged) onChanged();
      } else if (el.dataset.fk === 'refresh-voices') {
        this.pickVoices();
        showToast(`フランス語音声を ${this.getFrVoices().length} 件検出しました`);
        if (onChanged) onChanged();
      }
    });
  }
};

// iOS Safari 起動直後の空リスト対策
if ('speechSynthesis' in window) {
  speech.pickVoices();
  let tries = 0;
  const poll = setInterval(() => {
    speech.pickVoices();
    if (voiceCache.frList.length || ++tries >= 6) clearInterval(poll);
  }, 400);
  speechSynthesis.onvoiceschanged = () => speech.pickVoices();
}

/* ---------- 4. オフライン耐性つき外部JSONローダー ---------- */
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

/* ---------- 5. 厳密JSONパーサー＆6種データ誤取込ガード ---------- */
function extractJsonString(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return '';
  // コードフェンス（```json ... ```）があれば優先抽出
  const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1].trim() : txt;

  // そのままパースできれば最優先
  try { JSON.parse(candidate); return candidate; } catch {}

  // 最初の { または [ から対応する閉じ括弧までを走査抽出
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

  // バックアップ形式の判定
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

/* ---------- 6. 学習カレンダー連携・弱点インボックス・統合ダッシュボード ---------- */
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

function clearInbox() {
  writeLS(KEYS.INBOX, []);
}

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

/* ---------- 7. 全5アプリ統合バックアップ＆復元 ---------- */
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
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `futsuken_all_backup_${payload.exportedAt}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return payload.exportedAt;
}

function restoreSuiteBackup(parsed) {
  if (!parsed || typeof parsed !== 'object') return { ok: false, msg: '無効なバックアップファイルです' };
  if (parsed.format === 'futsuken_suite_backup_v1' && parsed.stores) {
    const map = [
      ['study', KEYS.STUDY],
      ['reading', KEYS.READING],
      ['grammar', KEYS.GRAMMAR],
      ['exam', KEYS.EXAM],
      ['speaking', KEYS.SPEAKING],
      ['prefs', KEYS.PREFS],
      ['inbox', KEYS.INBOX]
    ];
    map.forEach(([k, lsKey]) => {
      if (parsed.stores[k] !== null && parsed.stores[k] !== undefined) {
        writeLS(lsKey, parsed.stores[k]);
      }
    });
    return { ok: true, mode: 'suite', msg: '全5アプリ＋共通設定を一括復元しました' };
  }
  // 従来の学習ノート単体バックアップとの後方互換
  if (Array.isArray(parsed.lessons)) {
    return { ok: true, mode: 'study_only', data: parsed, msg: '学習ノート単体バックアップから復元しました' };
  }
  return { ok: false, msg: '対応していないバックアップ形式です' };
}

window.FK = Object.freeze({
  KEYS, APPS, GRADES, RATES, ACCENTS,
  esc, fmtRate, fmtClock, fmtYMD, todayStr, diffDays, waitMs, shuffle, normText, normNum,
  readLS, writeLS, showToast, buildHref, initBackLink,
  loadPrefs, savePrefs, cycleRate, onPrefsSync,
  speech, loadRemoteJsonFiles, parseJsonInput, detectJsonType,
  markStudyToday, getInbox, pushToInbox, removeFromInbox, clearInbox,
  getDashboardSummary, exportSuiteBackup, restoreSuiteBackup
});
})();