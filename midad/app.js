/* مِداد — PDF → lessons → explanation (text + speech), all in the browser. */
(function () {
  'use strict';

  var PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  var API_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  var LS_SETTINGS = 'midad.settings.v1';
  var LS_DOC = 'midad.doc.v1';

  var $ = function (s) { return document.querySelector(s); };

  // ---------------------------------------------------------------- settings
  var settings = { key: '', model: 'gemini-4-hydrogen', lang: 'auto', rate: 1, voice: '',
    voiceEngine: 'gemini', ttsVoice: 'Kore', ttsModel: 'gemini-3.8-flash-tts', ttsAccent: 'auto', depth: 'deep' };

  function loadSettings() {
    try {
      var raw = localStorage.getItem(LS_SETTINGS);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && typeof s === 'object') {
          if (typeof s.key === 'string') settings.key = s.key;
          if (typeof s.model === 'string') settings.model = s.model;
          if (typeof s.lang === 'string') settings.lang = s.lang;
          if (s.rate) settings.rate = Number(s.rate) || 1;
          if (typeof s.voice === 'string') settings.voice = s.voice;
          if (typeof s.voiceEngine === 'string') settings.voiceEngine = s.voiceEngine;
          if (typeof s.ttsVoice === 'string') settings.ttsVoice = s.ttsVoice;
          if (typeof s.ttsModel === 'string') settings.ttsModel = s.ttsModel;
          if (typeof s.ttsAccent === 'string') settings.ttsAccent = s.ttsAccent;
          if (typeof s.depth === 'string') settings.depth = s.depth;
        }
      }
    } catch (e) { /* ignore */ }
  }

  function saveSettings() {
    try { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }

  // -------------------------------------------------------------------- toast
  var toastTimer = null;
  function toast(msg, ms) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, ms || 3200);
  }

  // ------------------------------------------------------------------ helpers
  function normalizeAr(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, '')
      .replace(/[\u0623\u0625\u0622]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .toLowerCase();
  }

  function countArabic(s) {
    var m = String(s || '').match(/[\u0600-\u06FF]/g);
    return m ? m.length : 0;
  }

  function countLatin(s) {
    var m = String(s || '').match(/[A-Za-z]/g);
    return m ? m.length : 0;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function words(s) { return (String(s).trim().match(/\S+/g) || []).length; }

  // ============================================================ PDF EXTRACTION

  function linesFromItems(items) {
    var arr = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it.str !== 'string') continue;
      if (!it.str.trim()) continue;
      var tr = it.transform || [1, 0, 0, 1, 0, 0];
      var size = Math.abs(tr[3]) || it.height || 10;
      arr.push({ str: it.str, x: tr[4], y: tr[5], w: it.width || 0, size: size });
    }
    arr.sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });

    var lines = [];
    for (var k = 0; k < arr.length; k++) {
      var cur = arr[k];
      var line = lines[lines.length - 1];
      var tol = Math.max(2, (line ? Math.max(line.size, cur.size) : cur.size) * 0.45);
      if (!line || Math.abs(line.y - cur.y) > tol) {
        lines.push({ y: cur.y, size: cur.size, items: [cur] });
      } else {
        line.items.push(cur);
        if (cur.size > line.size) line.size = cur.size;
      }
    }

    var out = [];
    for (var l = 0; l < lines.length; l++) {
      var L = lines[l];
      L.items.sort(function (a, b) { return a.x - b.x; });
      var asc = joinItems(L.items, L.size);
      if (countArabic(asc) > countLatin(asc)) L.items.reverse();
      var text = joinItems(L.items, L.size);
      if (text) {
        text = cleanLine(text);
        out.push({ text: text, size: Math.round(L.size * 10) / 10 });
      }
    }
    return out;
  }


  // repair the artifacts real Arabic PDFs come with
  function cleanLine(t) {
    var out = String(t);
    try { out = out.normalize('NFKC'); } catch (e) { /* old browser */ }
    out = out
      .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
      .replace(/([\u064B-\u0652\u0670])([\u0621-\u064A\u0649])/g, '$2$1')
      .replace(/([^\s])\s+(\u0627[\u064B-\u064D])/g, '$1$2')
      .replace(/\u0627\u0627\u0644/g, '\u0627\u0644\u0627')
      .replace(/\u0627([\u0623\u0625\u0622])\u0644/g, '\u0627\u0644$1')
      .replace(/\s+/g, ' ')
      .trim();
    out = maybeReverse(out);
    // a line never starts with punctuation in Arabic; it belongs at the end
    var m = out.match(/^([.\u060C\u061B:\u061F!?\)\]\u00BB\u201D]+)\s*/);
    if (m && out.length > m[0].length) out = out.slice(m[0].length) + m[1];
    return out;
  }

  function joinItems(items, size) {
    var out = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (i > 0) {
        var prev = items[i - 1];
        var prevEnd = prev.x + (prev.w || 0);
        var thisEnd = it.x + (it.w || 0);
        var gap = Math.max(it.x - prevEnd, prev.x - thisEnd);
        if (gap > size * 0.22) out += ' ';
      }
      out += it.str;
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  function extractPdf(file, onProgress, pageLimit) {
    if (!window.pdfjsLib) {
      return Promise.reject(new Error('مكتبة قراءة الـ PDF مش محمّلة. اتأكد إنك متصل بالنت وحدّث الصفحة.'));
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    return file.arrayBuffer().then(function (buf) {
      return window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    }).then(function (pdf) {
      var pages = [];
      var chain = Promise.resolve();
      var _loop = function (p) {
        chain = chain.then(function () {
          return pdf.getPage(p).then(function (page) {
            return page.getTextContent().then(function (tc) {
              pages.push(linesFromItems(tc.items));
              onProgress(p, pdf.numPages);
            });
          });
        });
      };
      var last = pageLimit ? Math.min(pageLimit, pdf.numPages) : pdf.numPages;
      for (var p = 1; p <= last; p++) _loop(p);
      return chain.then(function () { return { pages: pages, pageCount: pdf.numPages, partial: last < pdf.numPages }; });
    });
  }


  var COMMON_AR = ['من','في','على','الى','إلى','عن','أن','التي','الذي','هذا','هذه','ثم','أو','كل','هو','هي','بين','بعد','قبل','كما','قد','لا','ما','مع','عند','حتى','لكن','حيث','وهو','وهي','إلا','بعض','جميع','يتم','يحدث','تكون','يكون','المادة','الخلية','الجهاز','الدرس','الفصل','الوحدات'];

  function readability(t) {
    var words = String(t || '').split(/\s+/).filter(Boolean);
    if (!words.length) return 0;
    var score = 0;
    for (var i = 0; i < words.length; i++) {
      var w = normalizeAr(words[i]).replace(/[^\u0621-\u064A]/g, '');
      if (!w) continue;
      for (var j = 0; j < COMMON_AR.length; j++) {
        if (normalizeAr(COMMON_AR[j]) === w) { score += 2; break; }
      }
      if (w.length > 3 && /^(ال|و|ب|ل|ك|ف)/.test(w)) score += 0.4;
    }
    return score / words.length;
  }

  // Some PDFs emit a whole line in visual order. If reversing reads better, reverse it.
  function maybeReverse(t) {
    if (!t || t.length < 8) return t;
    if (/[0-9A-Za-z]/.test(t)) return t;
    var rev = t.split('').reverse().join('');
    rev = rev.replace(/([\u064B-\u0652\u0670])([\u0621-\u064A\u0649])/g, '$2$1');
    return readability(rev) > readability(t) + 0.3 ? rev : t;
  }

  function looksBroken(t) {
    if (!t) return true;
    var ar = countArabic(t);
    var la = countLatin(t);
    if (ar < 3) return true;
    if (la > ar) return true;
    var pf = (t.match(/[\uFB50-\uFEFF]/g) || []).length;
    if (pf > t.length * 0.3) return true;
    if (/(.)\1{3,}/.test(t)) return true;
    return false;
  }

  function cleanTitle(raw, pageFrom, fallbackIndex) {
    var t = String(raw || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/[\.\u00B7\u2022\u2026_\-\u2013\u2014]+$/g, '');
    t = t.replace(/^[\s\.\u00B7\u2022\-\u2013\u2014]+/g, '');
    t = t.replace(/\.{2,}\s*\d{0,3}$/g, '');
    t = t.replace(/\s+\d{1,3}$/g, '');
    if (looksBroken(t)) return pageFrom ? ('صفحة ' + pageFrom) : ('درس ' + (fallbackIndex || 1));
    if (t.length > 72) {
      var cut = t.slice(0, 72);
      var sp = cut.lastIndexOf(' ');
      t = (sp > 30 ? cut.slice(0, sp) : cut) + '…';
    }
    return t;
  }

  // ================================================================ STRUCTURE

  var HEAD_RE = /^(الدرس|الوحدة|الفصل|الباب|المحاضرة|الجزء|lesson|unit|chapter|section|part)\b/i;
  var NUM_RE = /^(\d{1,3}|[IVXLC]{1,5})[\.\)\-–—]\s*\S/;

  function buildDoc(name, pages, pageCount) {
    var all = [];
    for (var p = 0; p < pages.length; p++) {
      for (var i = 0; i < pages[p].length; i++) {
        var l = pages[p][i];
        all.push({ text: l.text, size: l.size, page: p + 1 });
      }
    }
    var sizes = [];
    for (var a = 0; a < all.length; a++) if (all[a].text.length > 25) sizes.push(all[a].size);
    sizes.sort(function (x, y) { return x - y; });
    var body = sizes.length ? sizes[Math.floor(sizes.length * 0.5)] : 11;

    var text = '';
    var lines = [];
    for (var j = 0; j < all.length; j++) {
      var L = all[j];
      var start = text.length;
      text += L.text + '\n';
      var heading = false;
      if (L.text.length <= 120) {
        if (L.size >= body * 1.12 && L.text.length > 2) heading = true;
        if (HEAD_RE.test(L.text) && L.text.length <= 90) heading = true;
        if (NUM_RE.test(L.text) && L.text.length <= 70 && L.size >= body * 1.02) heading = true;
      }
      lines.push({ start: start, end: text.length, page: L.page, size: L.size, heading: heading });
    }

    var doc = { name: name, pageCount: pageCount, text: text, lines: lines, bodySize: body };
    doc.sections = buildSections(doc);
    return doc;
  }

  function buildSections(doc) {
    var lines = doc.lines;
    var marks = [];
    for (var i = 0; i < lines.length; i++) if (lines[i].heading) marks.push(i);

    // headings too dense (e.g. every line) → treat as no headings
    if (marks.length > Math.max(6, lines.length / 6)) marks = marks.filter(function (_, k) { return k % 3 === 0; });

    var sections = [];
    if (marks.length >= 2) {
      if (lines[marks[0]].start > 400) {
        sections.push(makeSection(doc, 0, lines[marks[0]].start, 'مقدمة'));
      }
      for (var m = 0; m < marks.length; m++) {
        var s = lines[marks[m]].start;
        var e = m + 1 < marks.length ? lines[marks[m + 1]].start : doc.text.length;
        if (e - s < 120) continue; // stray heading
        var rawTitle = doc.text.slice(s, lines[marks[m]].end).trim();
        var clean = cleanTitle(rawTitle, lines[marks[m]].page, m + 1);
        sections.push(makeSection(doc, s, e, clean));
      }
    }
    if (sections.length < 2) sections = chunkSections(doc);
    sections.forEach(function (sec, idx) { sec.id = 'sec-' + idx; });
    return sections;
  }

  function chunkSections(doc) {
    var lines = doc.lines;
    var out = [];
    var i = 0;
    var guard = 0;
    while (i < lines.length && guard++ < 4000) {
      var start = lines[i].start;
      var target = start + 2400;
      var j = i;
      while (j + 1 < lines.length && lines[j].end < target) j++;
      var end = lines[j].end;
      var pFrom = lines[i].page;
      var pTo = lines[j].page;
      out.push(makeSection(doc, start, end, pTo > pFrom ? ('صفحات ' + pFrom + '–' + pTo) : ('صفحة ' + pFrom)));
      i = j + 1;
    }
    if (!out.length) out.push(makeSection(doc, 0, doc.text.length, 'المادة كلها'));
    return out;
  }

  function makeSection(doc, start, end, title) {
    var pFrom = 0, pTo = 0;
    for (var i = 0; i < doc.lines.length; i++) {
      var L = doc.lines[i];
      if (L.end <= start) continue;
      if (L.start >= end) break;
      if (!pFrom) pFrom = L.page;
      pTo = L.page;
    }
    return {
      title: String(title || '').replace(/\s+/g, ' ').slice(0, 120) || 'درس',
      start: start, end: end,
      pageFrom: pFrom, pageTo: pTo,
      words: words(doc.text.slice(start, end))
    };
  }

  function sectionText(doc, sec) { return doc.text.slice(sec.start, sec.end); }

  // ================================================================ SENTENCES

  function splitSentences(s) {
    var parts = String(s).split(/(?<=[\.!\?؟…])\s+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      while (p.length > 260) {
        var cut = Math.max(p.lastIndexOf('،', 260), p.lastIndexOf(',', 260), p.lastIndexOf('؛', 260), p.lastIndexOf(' ', 260));
        if (cut < 90) cut = 259;
        out.push(p.slice(0, cut + 1).trim());
        p = p.slice(cut + 1).trim();
      }
      if (p) out.push(p);
    }
    return out;
  }

  function paragraphsOf(doc, sec) {
    var lines = doc.lines;
    var paras = [];
    var cur = '';
    var started = false;
    for (var i = 0; i < lines.length; i++) {
      var L = lines[i];
      if (L.end <= sec.start) continue;
      if (L.start >= sec.end) break;
      var t = doc.text.slice(L.start, L.end).trim();
      if (!t) continue;
      if (L.heading) {
        if (cur) { paras.push({ text: cur }); cur = ''; }
        if (!paras.length && normalizeAr(t) === normalizeAr(sec.title)) continue;
        paras.push({ heading: true, text: t });
        continue;
      }
      if (started && L.start < sec.start + 1) continue;
      cur = cur ? cur + ' ' + t : t;
      started = true;
      if (/[\.!\?؟…:]["'”’\)\]]?$/.test(t) || cur.length > 900) {
        paras.push({ text: cur });
        cur = '';
      }
    }
    if (cur) paras.push({ text: cur });
    return paras;
  }

  // ===================================================================== TTS

  var tts = {
    list: [], i: 0, kind: null, playing: false, gen: 0, paused: false, voice: null,
    engine: 'device', audio: null, url: null, pending: {}, disabled: false, status: '', warned: false
  };

  var GEMINI_VOICES = [
    ['Kore', 'Kore — رصين وواضح'], ['Sulafat', 'Sulafat — دافي'], ['Achernar', 'Achernar — ناعم'],
    ['Charon', 'Charon — معلوماتي'], ['Aoede', 'Aoede — خفيف'], ['Leda', 'Leda — شبابي'],
    ['Orus', 'Orus — حازم'], ['Puck', 'Puck — حيوي'], ['Zephyr', 'Zephyr — مشرق'],
    ['Sadaltager', 'Sadaltager — مثقف'], ['Algenib', 'Algenib — خشن'], ['Despina', 'Despina — هادي'],
    ['Erinome', 'Erinome — صافي'], ['Gacrux', 'Gacrux — ناضج'], ['Achird', 'Achird — ودود'],
    ['Vindemiatrix', 'Vindemiatrix — لطيف'], ['Schedar', 'Schedar — متساوي'], ['Umbriel', 'Umbriel — مسترخي']
  ];

  function pickVoice() {
    var voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    if (!voices.length) return null;
    if (settings.voice) {
      for (var i = 0; i < voices.length; i++) if (voices[i].voiceURI === settings.voice) return voices[i];
    }
    var ar = voices.filter(function (v) { return /^ar/i.test(v.lang); });
    if (!ar.length) return null;
    for (var j = 0; j < ar.length; j++) if (/EG|Egypt/i.test(ar[j].lang + ' ' + ar[j].name)) return ar[j];
    return ar[0];
  }

  function fillVoices() {
    var sel = $('#voice');
    if (!sel || !window.speechSynthesis) return;
    var voices = window.speechSynthesis.getVoices() || [];
    var ar = voices.filter(function (v) { return /^ar/i.test(v.lang); });
    var list = ar.length ? ar : voices;
    sel.innerHTML = '';
    var opt0 = document.createElement('option');
    opt0.value = '';
    opt0.textContent = ar.length ? 'تلقائي (عربي)' : (voices.length ? 'افتراضي الجهاز' : 'مفيش أصوات');
    sel.appendChild(opt0);
    for (var i = 0; i < list.length; i++) {
      var o = document.createElement('option');
      o.value = list[i].voiceURI;
      o.textContent = list[i].name + ' (' + list[i].lang + ')';
      sel.appendChild(o);
    }
    sel.value = settings.voice || '';
    tts.voice = pickVoice();
  }

  function chunkText(t, max) {
    var out = [];
    var rest = String(t).trim();
    while (rest.length > max) {
      var cut = Math.max(rest.lastIndexOf(' ', max), rest.lastIndexOf('،', max), rest.lastIndexOf('.', max));
      if (cut < max * 0.4) cut = max;
      out.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) out.push(rest);
    return out;
  }

  function clearHighlight() {
    var els = document.querySelectorAll('.is-speaking');
    for (var i = 0; i < els.length; i++) els[i].classList.remove('is-speaking');
  }

  function ttsStop(quiet) {
    tts.gen++;
    tts.playing = false;
    tts.paused = false;
    tts.status = '';
    if (tts.audio) {
      try { tts.audio.onended = null; tts.audio.ontimeupdate = null; tts.audio.pause(); } catch (e) { /* ignore */ }
      try { tts.audio.removeAttribute('src'); } catch (e) { /* ignore */ }
    }
    if (tts.url) { URL.revokeObjectURL(tts.url); tts.url = null; }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    clearHighlight();
    updatePlayer();
    if (!quiet) { tts.i = 0; }
  }

  function useGemini() {
    return !!(settings.key && settings.voiceEngine !== 'device' && !tts.disabled);
  }

  function ttsStart(chunks, kind, fromIdx) {
    if (!chunks || !chunks.length) { toast('مفيش نص يتقرا هنا.'); return; }
    ttsStop(true);
    tts.list = chunks;
    tts.kind = kind;
    tts.i = fromIdx || 0;
    tts.playing = true;
    tts.paused = false;
    tts.engine = useGemini() ? 'gemini' : 'device';
    if (tts.engine === 'device') {
      if (!window.speechSynthesis) { toast('المتصفح ده مش بيدعم القراءة الصوتية.'); tts.playing = false; return; }
      tts.voice = pickVoice();
      if (!tts.voice && !tts.warned) {
        tts.warned = true;
        toast('مفيش صوت عربي على الجهاز — هيتقرا بالصوت الافتراضي.');
      }
      speakChunkDevice();
    } else {
      playGemini();
    }
  }

  // ---------- quota bookkeeping (honest, session only) ----------
  var quota = { audio: 0, text: 0, last: null, resetLabel: '' };

  function bumpQuota(kind) {
    quota[kind]++;
    renderQuotaNote();
  }

  function parseQuotaError(data) {
    try {
      var details = (data && data.error && data.error.details) || [];
      for (var i = 0; i < details.length; i++) {
        var d = details[i];
        var v = (d.violations && d.violations[0]) || null;
        if (v) return { id: v.quotaId || '', value: v.quotaValue || '', metric: v.quotaMetric || '' };
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function nextResetLabel() {
    try {
      var fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hour12: false });
      var d = new Date();
      d.setMinutes(0, 0, 0);
      for (var i = 0; i < 48; i++) {
        d = new Date(d.getTime() + 3600000);
        var parts = fmt.formatToParts(d);
        var hour = '';
        for (var j = 0; j < parts.length; j++) if (parts[j].type === 'hour') hour = parts[j].value;
        if (hour === '00' || hour === '24') {
          return d.toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }) +
            ' بتوقيت القاهرة';
        }
      }
    } catch (e) { /* ignore */ }
    return '١٠ الصبح بتوقيت القاهرة';
  }

  function renderQuotaNote() {
    var el = $('#quota-note');
    if (!el) return;
    if (!quota.audio && !quota.text) {
      el.textContent = 'لسه مفيش طلبات في الجلسة دي.';
      return;
    }
    var txt = 'الجلسة دي: ' + quota.audio + ' طلب صوت' + (quota.text ? (' و' + quota.text + ' طلب شرح') : '') + '.';
    if (quota.last) txt += ' آخر حد وصلته من جوجل: ' + (quota.last.value || '؟') + ' (' + (quota.last.id || quota.last.metric || 'حصة') + ').';
    txt += ' لو الحد خلص، القراءة بتكمل بصوت الجهاز من نفس المكان، والعداد بيرجع ' + (quota.resetLabel || nextResetLabel()) + '.';
    el.textContent = txt;
  }

  // ---------- Gemini TTS: one request per paragraph, cached in the browser ----------
  var TTS_CACHE_DB = 'midad-audio';

  function idbOpen() {
    return new Promise(function (resolve, reject) {
      var rq = indexedDB.open(TTS_CACHE_DB, 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('audio'); };
      rq.onsuccess = function () { resolve(rq.result); };
      rq.onerror = function () { reject(rq.error); };
    });
  }
  function idbGet(k) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve) {
        var rq = db.transaction('audio', 'readonly').objectStore('audio').get(k);
        rq.onsuccess = function () { resolve(rq.result && rq.result.blob ? rq.result.blob : null); };
        rq.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }
  function idbPut(k, blob) {
    return idbOpen().then(function (db) {
      db.transaction('audio', 'readwrite').objectStore('audio').put({ blob: blob, at: Date.now() }, k);
    }).catch(function () { /* ignore */ });
  }
  function idbCount() {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve) {
        var rq = db.transaction('audio', 'readonly').objectStore('audio').count();
        rq.onsuccess = function () { resolve(rq.result); };
        rq.onerror = function () { resolve(0); };
      });
    }).catch(function () { return 0; });
  }
  function idbClear() {
    return idbOpen().then(function (db) {
      db.transaction('audio', 'readwrite').objectStore('audio').clear();
    }).catch(function () { /* ignore */ });
  }

  function styleHint() {
    if (settings.ttsAccent === 'eg') return 'natural Egyptian Arabic narration, clear and unhurried';
    if (settings.ttsAccent === 'msa') return 'clear formal Arabic narration, measured pace';
    return 'clear natural narration for studying, unhurried';
  }

  function b64ToBytes(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function wavFromPcm(bytes, rate, channels) {
    rate = rate || 24000;
    channels = channels || 1;
    var header = new ArrayBuffer(44);
    var v = new DataView(header);
    var write = function (off, str) { for (var i = 0; i < str.length; i++) v.setUint8(off + i, str.charCodeAt(i)); };
    write(0, 'RIFF'); v.setUint32(4, 36 + bytes.length, true); write(8, 'WAVE');
    write(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, channels, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * channels * 2, true); v.setUint16(32, channels * 2, true);
    v.setUint16(34, 16, true); write(36, 'data'); v.setUint32(40, bytes.length, true);
    return new Blob([header, bytes], { type: 'audio/wav' });
  }

  function extractAudio(data) {
    var steps = (data && data.steps) || [];
    for (var i = 0; i < steps.length; i++) {
      var st = steps[i];
      if (!st || st.type !== 'model_output') continue;
      var content = st.content || [];
      for (var j = 0; j < content.length; j++) {
        var c = content[j];
        if (c && c.type === 'audio' && c.data) return { data: c.data, mime: c.mime_type || 'audio/wav' };
        if (c && c.inlineData && c.inlineData.data) return { data: c.inlineData.data, mime: c.inlineData.mimeType || 'audio/wav' };
        if (c && c.inline_data && c.inline_data.data) return { data: c.inline_data.data, mime: c.inline_data.mime_type || 'audio/wav' };
      }
    }
    var cands = (data && data.candidates) || [];
    for (var k = 0; k < cands.length; k++) {
      var parts = (cands[k].content && cands[k].content.parts) || [];
      for (var m = 0; m < parts.length; m++) {
        var pd = parts[m].inlineData || parts[m].inline_data;
        if (pd && pd.data) return { data: pd.data, mime: pd.mimeType || pd.mime_type || 'audio/wav' };
      }
    }
    return null;
  }

  function audioBlob(audio) {
    var bytes = b64ToBytes(audio.data);
    if (/l16|pcm|raw/i.test(audio.mime)) return wavFromPcm(bytes, 24000, 1);
    if (/wav|wave/i.test(audio.mime)) return new Blob([bytes], { type: 'audio/wav' });
    if (/mp3|mpeg/i.test(audio.mime)) return new Blob([bytes], { type: 'audio/mpeg' });
    if (/ogg|opus/i.test(audio.mime)) return new Blob([bytes], { type: 'audio/ogg' });
    return new Blob([bytes], { type: audio.mime || 'audio/wav' });
  }

  function fetchTts(text) {
    var body = {
      model: settings.ttsModel || 'gemini-3.8-flash-tts',
      input: [{
        type: 'user_input',
        content: [{ type: 'text', text: text, annotations: [{ type: 'speech_metadata', style: styleHint() }] }]
      }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice: settings.ttsVoice || 'Kore' }] },
      store: false
    };
    return postJson(API_URL, body).catch(function (err) {
      if (!err || !err.retryLegacy) throw err;
      var model = settings.ttsModel || 'gemini-3.8-flash-tts';
      return postJson('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        contents: [{ parts: [{ text: text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: settings.ttsVoice || 'Kore' } } }
        }
      });
    }).then(function (r) {
      bumpQuota('audio');
      var audio = extractAudio(r.data);
      if (!audio) throw new Error('مفيش صوت في الرد.');
      return audioBlob(audio);
    });
  }

  function audioKey(text) {
    return [settings.ttsModel, settings.ttsVoice, settings.ttsAccent, text].join('|');
  }

  function getAudio(text) {
    var k = audioKey(text);
    var hit = tts.pending[k];
    if (hit) return hit;
    var p = idbGet(k).then(function (blob) {
      if (blob) return blob;
      return fetchTts(text).then(function (b) { idbPut(k, b); return b; });
    });
    tts.pending[k] = p;
    p.then(function () { delete tts.pending[k]; }, function () { delete tts.pending[k]; });
    return p;
  }

  function prefetch(idx) {
    if (!tts.list[idx]) return;
    getAudio(tts.list[idx].text).catch(function () { /* ignore */ });
  }

  // ---------- highlight: exact paragraph, sentence estimated from audio duration ----------
  function highlightSentence(chunk, i) {
    if (!chunk || !chunk.sentences || !chunk.sentences[i]) return;
    if (chunk.active === i) return;
    chunk.active = i;
    var els = document.querySelectorAll('.is-speaking');
    for (var k = 0; k < els.length; k++) els[k].classList.remove('is-speaking');
    chunk.sentences[i].el.classList.add('is-speaking');
    var r = chunk.sentences[i].el.getBoundingClientRect();
    if (r.top < 80 || r.bottom > window.innerHeight - 110) chunk.sentences[i].el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function syncByTime(chunk, audio) {
    var sents = chunk.sentences || [];
    if (sents.length < 2) return;
    var total = 0;
    for (var i = 0; i < sents.length; i++) total += sents[i].text.length;
    if (!total) return;
    var bounds = [];
    var acc = 0;
    for (var j = 0; j < sents.length; j++) {
      bounds.push(acc / total);
      acc += sents[j].text.length;
    }
    var update = function () {
      var d = audio.duration;
      if (!d || !isFinite(d) || d <= 0) return;
      var f = Math.min(0.999, Math.max(0, audio.currentTime / d));
      var idx = 0;
      for (var k = 0; k < bounds.length; k++) if (f >= bounds[k]) idx = k;
      highlightSentence(chunk, idx);
    };
    audio.ontimeupdate = update;
    audio.onloadedmetadata = update;
    update();
  }

  function playGemini() {
    if (!tts.playing) return;
    var gen = tts.gen;
    var chunk = tts.list[tts.i];
    if (!chunk) {
      tts.playing = false;
      tts.status = '';
      clearHighlight();
      updatePlayer();
      if (!tts.lastNoticeAt || Date.now() - tts.lastNoticeAt > 5000) toast('خلص.');
      return;
    }
    chunk.active = -1;
    highlightSentence(chunk, 0);
    tts.status = 'بجهّز الصوت…';
    updatePlayer();
    getAudio(chunk.text).then(function (blob) {
      if (gen !== tts.gen || !tts.playing) return;
      var url = URL.createObjectURL(blob);
      var audio = tts.audio || new Audio();
      tts.audio = audio;
      if (tts.url) URL.revokeObjectURL(tts.url);
      tts.url = url;
      audio.src = url;
      audio.playbackRate = Number(settings.rate) || 1;
      syncByTime(chunk, audio);
      audio.onended = function () {
        if (gen !== tts.gen) return;
        tts.i++;
        playGemini();
      };
      audio.onerror = function () { fallbackToDevice('الصوت مش راضي يشتغل.'); };
      tts.status = '';
      updatePlayer();
      audio.play().then(function () {
        prefetch(tts.i + 1);
        prefetch(tts.i + 2);
      }).catch(function () { fallbackToDevice('المتصفح منع تشغيل الصوت، دوس تشغيل تاني.'); });
    }).catch(function (err) {
      if (gen !== tts.gen) return;
      if (err && err.quota) { quota.last = err.quota; renderQuotaNote(); }
      fallbackToDevice(audioErrorMessage(err));
    });
  }

  function speakChunkDevice() {
    var gen = tts.gen;
    if (!tts.playing) return;
    var chunk = tts.list[tts.i];
    if (!chunk) {
      ttsStop(true);
      if (!tts.lastNoticeAt || Date.now() - tts.lastNoticeAt > 5000) toast('خلص الدرس.');
      return;
    }
    chunk.active = -1;
    highlightSentence(chunk, 0);
    tts.status = '';
    updatePlayer();
    var u = new SpeechSynthesisUtterance(chunk.text);
    if (tts.voice) { u.voice = tts.voice; u.lang = tts.voice.lang; }
    else u.lang = countArabic(chunk.text) > countLatin(chunk.text) ? 'ar-EG' : 'en-US';
    u.rate = Number(settings.rate) || 1;
    u.onboundary = function (e) {
      if (gen !== tts.gen || !chunk.sentences || chunk.sentences.length < 2) return;
      if (typeof e.charIndex !== 'number') return;
      var acc = 0;
      for (var i = 0; i < chunk.sentences.length; i++) {
        acc += chunk.sentences[i].text.length + 1;
        if (e.charIndex < acc) { highlightSentence(chunk, i); return; }
      }
    };
    u.onend = function () {
      if (gen !== tts.gen) return;
      tts.i++;
      speakChunkDevice();
    };
    u.onerror = function (e) {
      if (gen !== tts.gen) return;
      if (e && (e.error === 'interrupted' || e.error === 'canceled')) return;
      tts.i++;
      speakChunkDevice();
    };
    window.speechSynthesis.speak(u);
  }

  function audioErrorMessage(err) {
    var st = err && err.status;
    if (st === 429) return 'حد صوت Gemini خلص دلوقتي. هكمل بصوت الجهاز.';
    if (st === 403 || st === 400) return 'المفتاح مش مسموح له بموديل الصوت ده. هكمل بصوت الجهاز.';
    if (st === 404) return 'موديل الصوت مش متاح للمفتاح ده. هكمل بصوت الجهاز.';
    return 'صوت Gemini وقع. هكمل بصوت الجهاز.';
  }

  function fallbackToDevice(msg) {
    if (tts.engine === 'device' && !msg) return;
    tts.engine = 'device';
    if (settings.key && settings.voiceEngine !== 'device' && !tts.disabled) {
      tts.disabled = true;
      tts.lastNoticeAt = Date.now();
      toast(msg || 'هكمل بصوت الجهاز.', 6000);
    }
    if (!tts.playing) return;
    tts.voice = pickVoice();
    speakChunkDevice();
  }

  function updatePlayer() {
    var play = $('#btn-play');
    if (!play) return;
    var running = tts.playing && !tts.paused;
    $('#icon-play').classList.toggle('hidden', running);
    $('#icon-pause').classList.toggle('hidden', !running);
    var state = $('#player-state');
    var what = $('#player-what');
    if (tts.status) state.textContent = tts.status;
    else if (running) state.textContent = 'بيتقرا… ' + (tts.i + 1) + '/' + tts.list.length;
    else if (tts.paused) state.textContent = 'واقف مؤقتاً';
    else state.textContent = 'جاهز';
    var label = tts.kind === 'explain' ? 'الشرح' : 'النص';
    if (tts.engine === 'gemini') label += ' · Gemini';
    what.textContent = label;
  }

  // ============================================================ FOCUS ACTIONS
  var FOCUS_SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      branches: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            children: { type: 'array', items: { type: 'string' } }
          },
          required: ['label', 'children']
        }
      }
    },
    required: ['title', 'branches']
  };

  function askModel(prompt, system, schema, maxTokens, opts) {
    var model = settings.model || 'gemini-4-hydrogen';
    var body = {
      model: model,
      input: prompt,
      system_instruction: system,
      generation_config: { max_output_tokens: maxTokens || 2000, thinking_level: 'low' },
      store: false
    };
    if (schema) body.response_format = { type: 'text', mime_type: 'application/json', schema: schema };
    bumpQuota('text');
    return postJson(API_URL, body, opts).catch(function (err) {
      if (!err || !err.retryLegacy) throw err;
      var legacy = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: system }] },
        generationConfig: { maxOutputTokens: maxTokens || 2000 }
      };
      if (schema) {
        legacy.generationConfig.responseMimeType = 'application/json';
        legacy.generationConfig.responseSchema = legacySchema(schema);
      }
      return postJson('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', legacy, opts);
    }).then(function (r) {
      var txt = extractText(r.data);
      if (!txt) throw new Error('الرد جه فاضي. جرّب تاني.');
      return txt;
    });
  }

  var FOCUS_PROMPTS = {
    explain: 'اشرح الفقرة دي بالتفصيل كأنك مدرّس خصوصي شاطر: ابدأ بالفكرة الأساسية في سطر، بعدين فسّر السبب والنتيجة مش الحفظ بس، اربطها باللي قبلها لو ينفع، اضرب مثال من الحياة، واذكر غلطة شائعة لو فيه. جمل قصيرة، وفقرات متوسطة، بدون رموز ماركداون.',
    summary: 'لخّص الفقرة دي في ٣ لـ٥ نقاط قصيرة. حافظ على أي أرقام أو تعريفات أو أسماء مهمة. بدون رموز ماركداون.',
    map: 'حوّل الفقرة دي لخريطة ذهنية. العنوان المركزي ٤ كلمات كحد أقصى. من ٣ لـ٦ فروع. كل فرع من ٢ لـ٤ نقاط، وكل نقطة ٤ كلمات كحد أقصى. كل حاجة بنفس لغة النص.'
  };

  function focusKey(action, text) {
    return action + '|' + settings.model + '|' + text.slice(0, 400) + '|' + text.length;
  }

  function runFocus(action, text, label) {
    if (!settings.key) {
      showFocus(label, '<div class="empty-card"><strong>محتاج مفتاح Gemini</strong>الشرح والتلخيص والخريطة كلهم بيستخدموا الموديل. حط المفتاح من الإعدادات.</div>');
      return;
    }
    var key = focusKey(action, text);
    var cached = state.focusCache[key];
    if (cached) { renderFocusResult(action, cached, label); return; }
    showFocus(label, '<p><span class="spinner"></span>' + (action === 'map' ? 'برسم الخريطة…' : 'بجهّز…') + '</p>');
    var system = 'أنت مدرّس خصوصي بيشرح مواد دراسية بوضوح. بترجع الرد اللي مطلوب منك بس.';
    var p = action === 'map'
      ? askModel(FOCUS_PROMPTS.map + '\n\nالفقرة:\n"""\n' + text + '\n"""', system, FOCUS_SCHEMA, 1400)
      : askModel(FOCUS_PROMPTS[action] + '\n\nالفقرة:\n"""\n' + text + '\n"""', system, null, 1400);
    p.then(function (raw) {
      var data = action === 'map' ? parseJson(raw) : { text: raw };
      state.focusCache[key] = data;
      renderFocusResult(action, data, label);
    }).catch(function (err) {
      showFocus(label, '<p class="err">' + escapeHtml(err.message || String(err)) + '</p>');
    });
  }

  function showFocus(label, html) {
    var box = $('#explain-body');
    $('#btn-copy').classList.add('hidden');
    box.innerHTML = '<div class="focus-head"><span class="focus-label">' + escapeHtml(label) + '</span>' +
      '<button type="button" class="btn btn-ghost small" id="focus-back">رجوع</button></div>' + html;
    var back = $('#focus-back');
    if (back) back.addEventListener('click', function () { renderExplain(state.section); });
    if (window.innerWidth < 900) setPane('explain');
  }

  function renderFocusResult(action, data, label) {
    if (action === 'map') {
      showFocus(label, '<div class="map-wrap" id="map-wrap"></div>' +
        '<div class="row" style="margin-top:12px"><button type="button" class="btn btn-soft small" id="btn-map-png">حمّل الخريطة صورة</button></div>');
      renderMindMap($('#map-wrap'), data);
      var btn = $('#btn-map-png');
      if (btn) btn.addEventListener('click', function () { downloadSvg($('#map-wrap svg'), (data.title || 'mindmap') + '.png'); });
      return;
    }
    var parts = String(data.text || '').split(/\n{1,}/).filter(function (x) { return x.trim(); });
    var html = '<div class="exp-text focus-text">' + parts.map(function (x) { return '<p>' + escapeHtml(x.trim()) + '</p>'; }).join('') + '</div>';
    showFocus(label, html);
  }

  // ---------------------------------------------------------------- mind map
  function wrapText(str, maxChars) {
    var words = String(str || '').split(/\s+/).filter(Boolean);
    var lines = [];
    var cur = '';
    for (var i = 0; i < words.length; i++) {
      var next = cur ? cur + ' ' + words[i] : words[i];
      if (next.length > maxChars && cur) { lines.push(cur); cur = words[i]; }
      else cur = next;
    }
    if (cur) lines.push(cur);
    return lines.slice(0, 3);
  }

  function renderMindMap(host, data) {
    if (!host) return;
    var branches = (data && data.branches ? data.branches : []).slice(0, 6);
    if (!branches.length) { host.innerHTML = '<p class="err">الخريطة رجعت فاضية. جرّب تاني.</p>'; return; }
    var W = 720, pad = 16, gap = 14;
    var palette = ['#1f6f5c', '#b4552d', '#3c6e9c', '#7a5aa8', '#2f7d3c', '#a8455e'];
    var nodes = [];
    var y = pad;
    var rootLines = wrapText(data.title || 'الموضوع', 18);
    var rootH = rootLines.length * 26 + 18;
    var rootNode = { kind: 'root', right: W - pad, w: Math.min(360, Math.max(180, maxLen(rootLines) * 15 + 40)), y: y, h: rootH, lines: rootLines, color: '#221f1b' };
    nodes.push(rootNode);
    y += rootH + 24;
    var branchNodes = [];
    for (var b = 0; b < branches.length; b++) {
      var color = palette[b % palette.length];
      var bl = wrapText(branches[b].label, 16);
      var bh = bl.length * 22 + 14;
      var bn = { kind: 'branch', right: W - pad - 46, w: Math.min(300, Math.max(140, maxLen(bl) * 13 + 34)), y: y, h: bh, lines: bl, color: color, parent: rootNode };
      nodes.push(bn);
      branchNodes.push(bn);
      y += bh + 10;
      var kids = (branches[b].children || []).slice(0, 5);
      for (var k = 0; k < kids.length; k++) {
        var kl = wrapText(kids[k], 22);
        var kh = kl.length * 20 + 12;
        var kn = { kind: 'leaf', right: W - pad - 92, w: Math.min(300, Math.max(120, maxLen(kl) * 11.5 + 30)), y: y, h: kh, lines: kl, color: color, parent: bn };
        nodes.push(kn);
        y += kh + 8;
      }
      y += gap;
    }
    var H = y + pad;
    var svg = [];
    svg.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" font-family="Readex Pro, Noto Naskh Arabic, sans-serif">');
    svg.push('<rect width="' + W + '" height="' + H + '" fill="#faf7f1"/>');
    // connectors first
    for (var n = 0; n < nodes.length; n++) {
      var node = nodes[n];
      if (!node.parent) continue;
      var p = node.parent;
      var px = p.right - 22;
      var py = p.y + p.h;
      var cy = node.y + node.h / 2;
      var cx = node.right - node.w + 8;
      svg.push('<path d="M' + px + ' ' + py + ' L' + px + ' ' + cy + ' L' + cx + ' ' + cy + '" fill="none" stroke="' + node.color + '" stroke-opacity="0.45" stroke-width="2.5" stroke-linecap="round"/>');
    }
    for (var m = 0; m < nodes.length; m++) {
      var nd = nodes[m];
      var x0 = nd.right - nd.w;
      var rx = nd.kind === 'leaf' ? 12 : 14;
      if (nd.kind === 'root') {
        svg.push('<rect x="' + x0 + '" y="' + nd.y + '" width="' + nd.w + '" height="' + nd.h + '" rx="18" fill="#221f1b"/>');
        svg.push('<text x="' + (nd.right - 18) + '" y="' + (nd.y + 26) + '" text-anchor="start" direction="rtl" font-size="21" font-weight="700" fill="#faf7f1">' +
          nd.lines.map(function (ln, li) { return '<tspan x="' + (nd.right - 18) + '" dy="' + (li ? 26 : 0) + '">' + escapeHtml(ln) + '</tspan>'; }).join('') + '</text>');
      } else if (nd.kind === 'branch') {
        svg.push('<rect x="' + x0 + '" y="' + nd.y + '" width="' + nd.w + '" height="' + nd.h + '" rx="' + rx + '" fill="' + nd.color + '"/>');
        svg.push('<text x="' + (nd.right - 14) + '" y="' + (nd.y + 21) + '" text-anchor="start" direction="rtl" font-size="17" font-weight="600" fill="#ffffff">' +
          nd.lines.map(function (ln, li) { return '<tspan x="' + (nd.right - 14) + '" dy="' + (li ? 22 : 0) + '">' + escapeHtml(ln) + '</tspan>'; }).join('') + '</text>');
      } else {
        svg.push('<rect x="' + x0 + '" y="' + nd.y + '" width="' + nd.w + '" height="' + nd.h + '" rx="' + rx + '" fill="#ffffff" stroke="' + nd.color + '" stroke-opacity="0.4"/>');
        svg.push('<text x="' + (nd.right - 12) + '" y="' + (nd.y + 19) + '" text-anchor="start" direction="rtl" font-size="15" fill="#221f1b">' +
          nd.lines.map(function (ln, li) { return '<tspan x="' + (nd.right - 12) + '" dy="' + (li ? 20 : 0) + '">' + escapeHtml(ln) + '</tspan>'; }).join('') + '</text>');
      }
    }
    svg.push('</svg>');
    host.innerHTML = svg.join('');
  }

  function maxLen(lines) {
    var m = 0;
    for (var i = 0; i < lines.length; i++) if (lines[i].length > m) m = lines[i].length;
    return m || 8;
  }

  function downloadSvg(svgEl, filename) {
    if (!svgEl) return;
    var src = new XMLSerializer().serializeToString(svgEl);
    var img = new Image();
    var blob = new Blob([src], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    img.onload = function () {
      var vb = (svgEl.getAttribute('viewBox') || '0 0 720 800').split(/\s+/);
      var vw = parseFloat(vb[2]) || 720;
      var vh = parseFloat(vb[3]) || 800;
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(vw * 2);
      canvas.height = Math.round(vh * 2);
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#faf7f1';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(function (b) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = filename || 'mindmap.png';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      }, 'image/png');
    };
    img.onerror = function () { toast('مش قادر أطلع الصورة، جرّب من متصفح تاني.'); };
    img.src = url;
  }

  // ============================================================== OCR MODE
  // Some ministry/InDesign PDFs ship a broken text layer (glyphs mapped to wrong
  // code points). No string repair can fix that, so those pages are read as images.

  var COMMON_AR_SET = (function () {
    var raw = 'في من على إلى عن أن إن التي الذي هذا هذه ذلك تلك هو هي هم لا ما مع قد كل بعد قبل ثم أو بين حتى لكن كما وقد وفي ومن كان كانت يكون تكون يتم بها به لها له منها منه عليها عليه الذين إذا لو لم لن ولا وما وهو وهي منذ خلال دون ضد حول عبر عند لدى بينما حينما عندما حيث إلا أما إما سوف لقد هل أين كيف متى لماذا أي بعض جميع غير مثل نحو أيضا كذلك فإن فيه فيها فيهم عليهم لهم منه منها منهم عنه عنها عنهم إليه إليها إليهم به بها بهم معه معها معهم بينه بينها بينهم تحت فوق أمام خلف داخل خارج وسط شبه ذات أولى أخرى أكبر أصغر أفضل أكثر أقل نفس نفسه عدة كثير قليل جدا فقط ربما ليس ليست هنا الآن اليوم عام سنة يوم وقت حين أثناء بسبب رغم حسب وفق وفقا بخصوص بشأن تجاه مقابل بدون سوى أنه لكنه ولذلك لذلك أولا ثانيا ثالثا أخيرا وأيضا إنه';
    var out = {};
    var parts = raw.split(/\s+/);
    for (var i = 0; i < parts.length; i++) if (parts[i]) out[normalizeAr(parts[i])] = 1;
    return out;
  })();

  function textQuality(lines) {
    var tokens = 0, good = 0, junk = 0;
    for (var i = 0; i < lines.length; i++) {
      var parts = String(lines[i].text || '').split(/\s+/);
      for (var j = 0; j < parts.length; j++) {
        var w = parts[j].replace(/[^\u0621-\u064A\u064B-\u0652]/g, '');
        if (w.length < 2) continue;
        tokens++;
        if (COMMON_AR_SET[normalizeAr(w)]) good++;
        if (parts[j].indexOf('\uFFFD') >= 0) junk++;
      }
    }
    if (!tokens) return 0;
    return (good / tokens) - (junk / tokens) * 2;
  }

  function looksLikeOcrDoc(pages) {
    var sample = [];
    for (var i = 0; i < pages.length && i < 6; i++) {
      if (!pages[i] || !pages[i].length) continue;
      sample = sample.concat(pages[i]);
    }
    if (!sample.length) return true;
    return textQuality(sample) < 0.17;
  }

  function ocrSections(pageCount) {
    var out = [];
    for (var p = 1; p <= pageCount; p++) {
      out.push({ id: 'ocr-' + p, title: 'صفحة ' + p, page: p, pageFrom: p, pageTo: p, words: 0, ocr: true, start: 0, end: 0 });
    }
    return out;
  }

  function fileKey(doc) {
    return 'ocr|' + (doc.name || '') + '|' + doc.pageCount;
  }

  function renderPageImage(pdf, pageNum) {
    return pdf.getPage(pageNum).then(function (page) {
      var base = page.getViewport({ scale: 1 });
      var scale = Math.min(2.4, 1800 / base.width);
      var viewport = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
        return canvas.toDataURL('image/jpeg', 0.82);
      });
    });
  }

  var OCR_PROMPT = 'استخرج كل النص العربي المطبوع في صورة صفحة الكتاب دي، حرفيًا وبالترتيب.\n' +
    'قواعد:\n' +
    '- اكتب النص زي ما هو بالظبط، من غير تعليق ولا وصف ولا عناوين من عندك.\n' +
    '- حافظ على التشكيل اللي موجود، وعلى الفقرات: كل فقرة في سطر منفصل.\n' +
    '- سيب العناوين زي ما هي في سطر لوحدها.\n' +
    '- لو فيه أرقام صفحات أو هوامش أو علامات مائية، تجاهلها.\n' +
    '- لو فيه كلمة مش واضحة، اكتب أقرب كلمة صحيحة.\n' +
    '- ممنوع أي ماركداون أو رموز، نص عربي صافي بس.';

  function transcribePage(doc, pageNum) {
    var key = fileKey(doc) + '|' + pageNum + '|' + (settings.ocrModel || settings.model);
    var hit = doc.ocrCache && doc.ocrCache[pageNum];
    if (hit) return Promise.resolve(hit);
    return idbGetText(key).then(function (cached) {
      if (cached) return cached;
      return getPdf(doc).then(function (pdf) {
        return renderPageImage(pdf, pageNum);
      }).then(function (dataUrl) {
        return transcribeImage(dataUrl).then(function (text) {
          idbPutText(key, text);
          return text;
        });
      });
    }).then(function (text) {
      if (!doc.ocrCache) doc.ocrCache = {};
      doc.ocrCache[pageNum] = text;
      return text;
    });
  }

  function transcribeImage(dataUrl) {
    var b64 = String(dataUrl).split(',')[1] || '';
    var model = settings.ocrModel || settings.model || 'gemini-4-hydrogen';
    var body = {
      contents: [{
        role: 'user',
        parts: [
          { text: OCR_PROMPT },
          { inlineData: { mimeType: 'image/jpeg', data: b64 } }
        ]
      }],
      generationConfig: { maxOutputTokens: 4096, temperature: 0 }
    };
    bumpQuota('text');
    return postJson('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', body)
      .then(function (r) {
        var txt = extractText(r.data);
        if (!txt) throw new Error('الموديل رجّع صفحة فاضية. جرّب تاني.');
        return txt.replace(/\r/g, '').trim();
      });
  }

  // text cache in the same IndexedDB store, as plain strings
  function idbGetText(k) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve) {
        var rq = db.transaction('audio', 'readonly').objectStore('audio').get(k);
        rq.onsuccess = function () { resolve(rq.result && rq.result.text ? rq.result.text : null); };
        rq.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }
  function idbPutText(k, text) {
    return idbOpen().then(function (db) {
      db.transaction('audio', 'readwrite').objectStore('audio').put({ text: text, at: Date.now() }, k);
    }).catch(function () { /* ignore */ });
  }

  var pdfCache = {};
  function getPdf(doc) {
    if (pdfCache[doc.name + doc.pageCount]) return Promise.resolve(pdfCache[doc.name + doc.pageCount]);
    if (!doc.fileBlob) return Promise.reject(new Error('لازم ترفع الملف تاني علشان أقدر أقرا الصفحات.'));
    return doc.fileBlob.arrayBuffer().then(function (buf) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      return window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    }).then(function (pdf) {
      pdfCache[doc.name + doc.pageCount] = pdf;
      return pdf;
    });
  }

  function sectionFromOcrText(doc, sec, text) {
    var start = doc.text.length;
    doc.text += (doc.text ? '\n' : '') + text + '\n';
    sec.start = start;
    sec.end = doc.text.length;
    sec.words = words(text);
    // rebuild lines for this section so the reader can paragraph it
    var arr = text.split('\n');
    var off = start;
    for (var i = 0; i < arr.length; i++) {
      var t = arr[i];
      var h = t.trim().length > 2 && t.trim().length < 60 && !/[.!؟?،:؛]$/.test(t.trim());
      doc.lines.push({ start: off, end: off + t.length + 1, page: sec.page, size: 12, heading: h });
      off += t.length + 1;
    }
    return sec;
  }

  function ocrOpenSection(sec) {
    state.section = sec;
    ttsStop(true);
    tts.list = [];
    $('#section-title').textContent = sec.title;
    $('#section-meta').textContent = (docOcrDone(sec) && sec.words)
      ? sec.words.toLocaleString('ar-EG') + ' كلمة · من صورة الصفحة'
      : 'من صورة الصفحة';
    var body = $('#reader-body');
    state.sentences = [];
    state.chunks = [];
    state.paraTexts = [];
    if (docOcrDone(sec)) {
      renderReader(sec);
      renderExplain(sec);
      return;
    }
    body.innerHTML = '<div class="empty-card"><strong>الصفحة دي لسه مش مقروءة</strong>' +
      'الملف ده نصه الأصلي مش سليم، فبقراه من الصورة بالموديل. الصفحة بتتحول مرة واحدة وبتتخزن على جهازك.' +
      '<div class="row" style="margin-top:12px"><button type="button" class="btn btn-primary" id="btn-ocr-one">اقرا الصفحة دي</button>' +
      '<button type="button" class="btn btn-ghost" id="btn-ocr-many">اقرا الصفحات الجاية</button></div></div>';
    var one = $('#btn-ocr-one');
    if (one) one.addEventListener('click', function () { runOcr([sec]); });
    var many = $('#btn-ocr-many');
    if (many) many.addEventListener('click', function () {
      var list = [];
      for (var i = sec.page; i < sec.page + 5 && i <= state.doc.pageCount; i++) {
        var s = findPageSection(i);
        if (s && !docOcrDone(s)) list.push(s);
      }
      runOcr(list.length ? list : [sec]);
    });
  }

  function hydrateOcrDoc(doc) {
    if (!doc || !doc.ocr) return Promise.resolve(0);
    var model = doc.ocrModel || settings.ocrModel || settings.model || '';
    var base = fileKey(doc);
    var chain = Promise.resolve();
    var found = 0, firstFound = 0;
    var mark = function (page) {
      return function () {
        return idbGetText(base + '|' + page + '|' + model).then(function (text) {
          if (!text) return null;
          var sec = findPageSection(page);
          if (!sec || docOcrDone(sec)) return null;
          sectionFromOcrText(doc, sec, text);
          if (!doc.ocrCache) doc.ocrCache = {};
          doc.ocrCache[page] = text;
          found++;
          if (!firstFound) firstFound = page;
          return null;
        });
      };
    };
    for (var p = 1; p <= doc.pageCount; p++) chain = chain.then(mark(p));
    return chain.then(function () {
      if (state.doc !== doc) return found;
      renderLessons(doc.sections, currentFilter());
      if (firstFound) openSection(findPageSection(firstFound));
      if (found) toast('رجّعت ' + found + ' صفحة متحوّلة من قبل. لو عايز تكمل، ارفع الملف تاني.', 6000);
      return found;
    });
  }

  function findPageSection(page) {
    for (var i = 0; i < state.doc.sections.length; i++) if (state.doc.sections[i].page === page) return state.doc.sections[i];
    return null;
  }

  function docOcrDone(sec) {
    return state.doc.ocrCache && state.doc.ocrCache[sec.page];
  }

  function runOcr(list) {
    if (!settings.key) { toast('تحويل الصفحات محتاج مفتاح Gemini.', 5000); return; }
    var body = $('#reader-body');
    var i = 0;
    var step = function () {
      if (i >= list.length) {
        renderReader(list[0]);
        renderExplain(list[0]);
        toast('خلصت ' + list.length + ' صفحة.');
        return;
      }
      var sec = list[i];
      body.innerHTML = '<p><span class="spinner"></span>بقرا صفحة ' + sec.page + '… (' + (i + 1) + ' من ' + list.length + ')</p>';
      transcribePage(state.doc, sec.page).then(function (text) {
        sectionFromOcrText(state.doc, sec, text);
        i++;
        step();
      }).catch(function (err) {
        showOcrError(err, list, i);
      });
    };
    step();
  }

  function showOcrError(err, list, i) {
    var body = $('#reader-body');
    var st = err && err.status ? (' (كود ' + err.status + ')') : '';
    body.innerHTML = '<div class="empty-card"><strong>التحويل وقف' + st + '</strong>' +
      escapeHtml(err && err.message ? err.message : String(err)) +
      '<div class="row" style="margin-top:12px"><button type="button" class="btn btn-soft" id="btn-ocr-retry">جرّب تاني</button></div></div>';
    var b = $('#btn-ocr-retry');
    if (b) b.addEventListener('click', function () { runOcr(list.slice(i)); });
  }

  // ------------------------------------------------- model list + real errors
  function fetchModelList() {
    return fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': settings.key }
    }).then(function (r) { return r.json(); }).then(function (d) {
      var list = (d && d.models) || [];
      return list.map(function (m) { return String(m.name || '').replace(/^models\//, ''); });
    }).catch(function () { return []; });
  }

  function ensureModel() {
    if (!settings.key) return Promise.resolve(false);
    return fetchModelList().then(function (names) {
      if (!names.length) return false;
      if (names.indexOf(settings.model) >= 0) return false;
      var prefer = ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];
      var pick = '';
      for (var i = 0; i < prefer.length && !pick; i++) if (names.indexOf(prefer[i]) >= 0) pick = prefer[i];
      if (!pick) {
        for (var j = 0; j < names.length; j++) if (/flash|hydrogen|pro/.test(names[j]) && names.indexOf(names[j]) >= 0) { pick = names[j]; break; }
      }
      if (!pick) return false;
      settings.model = pick;
      settings.ocrModel = pick;
      saveSettings();
      toast('الموديل اللي في الإعدادات مش موجود للمفتاح ده، فاخترت ' + pick + '.', 6000);
      return true;
    });
  }

  // ================================================================== STATE

  var state = { doc: null, section: null, explain: {}, sentences: [], chunks: [], explainList: [], explainChunks: [], paraTexts: [], focusCache: {} };

  function openDoc(doc, keepSectionId) {
    state.doc = doc;
    state.explain = {};
    $('#screen-upload').classList.add('hidden');
    $('#screen-work').classList.remove('hidden');
    $('#doc-name').textContent = doc.name || 'مادة';
    var meta = [];
    if (doc.pageCount) meta.push(doc.pageCount + ' صفحة');
    meta.push(doc.sections.length + ' درس');
    if (doc.ocr) meta.push('قراءة من الصور');
    else meta.push(words(doc.text).toLocaleString('ar-EG') + ' كلمة');
    var mb = $('#btn-mode');
    if (mb) mb.textContent = doc.ocr ? 'اقرا النص الأصلي' : 'اقرا من الصور';
    $('#doc-meta').textContent = meta.join(' · ');
    renderLessons(doc.sections);
    var sec = null;
    if (keepSectionId) {
      for (var i = 0; i < doc.sections.length; i++) if (doc.sections[i].id === keepSectionId) sec = doc.sections[i];
    }
    openSection(sec || doc.sections[0]);
    setPane('home');
    renderHome();
    saveDoc(doc);
  }

  function setDocMode(mode) {
    var doc = state.doc;
    if (!doc || !doc.fileBlob) { toast('ارفع الملف تاني الأول.'); return; }
    if (mode === 'ocr') {
      doc.ocr = true;
      doc.ocrCache = doc.ocrCache || {};
      doc.text = '';
      doc.lines = [];
      doc.sections = ocrSections(doc.pageCount);
      openDoc(doc);
      toast('بقيت بقرا من صور الصفحات. كل صفحة بتتحول مرة واحدة.', 5000);
      return;
    }
    showProgress(0, 0);
    extractPdf(doc.fileBlob, showProgress).then(function (r) {
      hideProgress();
      var d2 = buildDoc(doc.name, r.pages, r.pageCount);
      d2.fileBlob = doc.fileBlob;
      openDoc(d2);
      toast('بقيت بقرا النص الأصلي.', 4000);
    }).catch(function (err) {
      hideProgress();
      toast((err && err.message) || 'مش قادر أقرا النص الأصلي.');
    });
  }

  function saveDoc(doc) {
    try {
      if (doc.ocr) {
        localStorage.setItem(LS_DOC, JSON.stringify({
          ocr: true, name: doc.name, pageCount: doc.pageCount,
          ocrModel: doc.ocrModel || settings.ocrModel || settings.model || '',
          sectionId: state.section ? state.section.id : '',
          savedAt: Date.now()
        }));
        return;
      }
      if (doc.text.length > 600000) { localStorage.removeItem(LS_DOC); return; }
      var pages = [], sizes = [], heads = [];
      for (var i = 0; i < doc.lines.length; i++) {
        pages.push(doc.lines[i].page);
        sizes.push(Math.round(doc.lines[i].size));
        heads.push(doc.lines[i].heading ? 1 : 0);
      }
      localStorage.setItem(LS_DOC, JSON.stringify({
        name: doc.name, pageCount: doc.pageCount, text: doc.text,
        pages: pages, sizes: sizes, heads: heads,
        sectionId: state.section ? state.section.id : '',
        savedAt: Date.now()
      }));
    } catch (e) { /* quota */ }
  }

  function loadSavedDoc() {
    try {
      var raw = localStorage.getItem(LS_DOC);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s) return null;
      if (s.ocr && s.pageCount) {
        var odoc = {
          name: s.name || 'مادة', pageCount: s.pageCount, text: '', lines: [], bodySize: 12,
          ocr: true, ocrCache: {}, ocrModel: s.ocrModel || '', fileBlob: null
        };
        odoc.sections = ocrSections(s.pageCount);
        return { doc: odoc, sectionId: s.sectionId };
      }
      if (typeof s.text !== 'string' || !s.text.length) return null;
      var lines = [];
      var arr = s.text.split('\n');
      var off = 0;
      for (var i = 0; i < arr.length; i++) {
        var t = arr[i];
        lines.push({
          start: off, end: off + t.length + 1,
          page: (s.pages && s.pages[i]) || 0,
          size: (s.sizes && s.sizes[i]) || 12,
          heading: !!(s.heads && s.heads[i])
        });
        off += t.length + 1;
      }
      var doc = { name: s.name, pageCount: s.pageCount || 0, text: s.text, lines: lines, bodySize: 12 };
      doc.sections = buildSections(doc);
      return { doc: doc, sectionId: s.sectionId };
    } catch (e) { return null; }
  }

  // ================================================================ LESSONS

  function renderLessons(sections, filter) {
    var ol = $('#lesson-list');
    ol.innerHTML = '';
    var shown = 0;
    for (var i = 0; i < sections.length; i++) {
      var sec = sections[i];
      if (filter && !filter.test(sec.title + ' ' + sectionText(state.doc, sec))) continue;
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'lesson-item' + (state.section && state.section.id === sec.id ? ' is-active' : '');
      b.innerHTML = '<span class="lesson-title">' + escapeHtml(sec.title) + '</span>' +
        '<span class="lesson-meta">' + (sec.pageFrom ? 'صفحة ' + sec.pageFrom + (sec.pageTo > sec.pageFrom ? '–' + sec.pageTo : '') + ' · ' : '') +
        sec.words.toLocaleString('ar-EG') + ' كلمة</span>';
      b.addEventListener('click', function (s) { return function () { openSection(s); }; }(sec));
      li.appendChild(b);
      ol.appendChild(li);
      shown++;
    }
    $('#lesson-count').textContent = shown + ' / ' + sections.length;
  }

  function openSection(sec) {
    if (!sec) return;
    if (sec.ocr) {
      ocrOpenSection(sec);
      renderLessons(state.doc.sections, currentFilter());
      if (window.innerWidth < 900) setPane('reader');
      return;
    }
    state.section = sec;
    ttsStop(true);
    tts.list = [];
    tts.kind = null;
    $('#section-title').textContent = sec.title;
    var meta = [];
    if (sec.pageFrom) meta.push('صفحة ' + sec.pageFrom + (sec.pageTo > sec.pageFrom ? '–' + sec.pageTo : ''));
    meta.push(sec.words.toLocaleString('ar-EG') + ' كلمة');
    $('#section-meta').textContent = meta.join(' · ');
    renderReader(sec);
    renderExplain(sec);
    renderLessons(state.doc.sections, currentFilter());
    saveDoc(state.doc);
    if (window.innerWidth < 900) setPane('reader');
  }

  function renderReader(sec) {
    var body = $('#reader-body');
    body.innerHTML = '';
    state.sentences = [];
    state.chunks = [];
    state.paraTexts = [];
    var paras = paragraphsOf(state.doc, sec);
    if (!paras.length) {
      body.innerHTML = '<p class="empty">مفيش نص مستخرج من الدرس ده. لو الملف مصور، الصق النص من الشاشة الأولى.</p>';
      return;
    }
    var idx = 0;
    for (var p = 0; p < paras.length; p++) {
      var para = paras[p];
      if (para.heading) {
        var h = document.createElement('p');
        h.className = 'heading-line';
        h.textContent = para.text;
        var hb = document.createElement('div');
        hb.className = 'para-block head';
        hb.appendChild(paraBar(para.text));
        hb.appendChild(h);
        body.appendChild(hb);
        continue;
      }
      var el = document.createElement('p');
      el.className = 'para-p';
      var sents = splitSentences(para.text);
      var chunk = { el: el, text: para.text, sentences: [], kind: 'text', active: -1 };
      for (var t = 0; t < sents.length; t++) {
        var span = document.createElement('span');
        span.className = 'sent';
        span.textContent = sents[t];
        span.dataset.i = String(idx);
        span.dataset.chunk = String(state.chunks.length);
        (function (ci) {
          span.addEventListener('click', function () {
            if (tts.playing || tts.paused) ttsStop(false);
            ttsStart(state.chunks, 'text', ci);
          });
        })(state.chunks.length);
        el.appendChild(span);
        el.appendChild(document.createTextNode(' '));
        var item = { text: sents[t], el: span };
        chunk.sentences.push(item);
        state.sentences.push(item);
        idx++;
      }
      if (chunk.sentences.length) state.chunks.push(chunk);
      var blockEl = document.createElement('div');
      blockEl.className = 'para-block';
      blockEl.appendChild(paraBar(para.text));
      blockEl.appendChild(el);
      body.appendChild(blockEl);
    }
  }

  function paraBar(text) {
    var pi = state.paraTexts.push(text) - 1;
    var bar = document.createElement('div');
    bar.className = 'p-bar';
    var acts = [['explain', 'شرح'], ['summary', 'تلخيص'], ['map', 'خريطة']];
    for (var i = 0; i < acts.length; i++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'p-act';
      b.dataset.act = acts[i][0];
      b.dataset.pi = String(pi);
      b.textContent = acts[i][1];
      bar.appendChild(b);
    }
    return bar;
  }

  function currentFilter() {
    var q = ($('#search').value || '').trim();
    if (!q) return null;
    var parts = normalizeAr(q).split(/\s+/).filter(Boolean).map(function (w) {
      return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    });
    if (!parts.length) return null;
    return new RegExp(parts.join('|'));
  }

  // ================================================================= SEARCH

  var searchTimer = null;
  function doSearch() {
    var q = ($('#search').value || '').trim();
    var box = $('#search-results');
    box.innerHTML = '';
    if (q.length < 2) { box.classList.add('hidden'); renderLessons(state.doc.sections, null); return; }
    var nq = normalizeAr(q);
    var text = state.doc.text;
    var ntext = normalizeAr(text);
    var hits = [];
    var from = 0;
    while (hits.length < 8) {
      var at = ntext.indexOf(nq, from);
      if (at < 0) break;
      hits.push(at);
      from = at + nq.length;
    }
    if (!hits.length) {
      box.classList.remove('hidden');
      box.innerHTML = '<div class="sr-item"><b>مفيش نتائج</b> لكلمة «' + escapeHtml(q) + '»</div>';
      renderLessons(state.doc.sections, null);
      return;
    }
    box.classList.remove('hidden');
    for (var i = 0; i < hits.length; i++) {
      var at2 = hits[i];
      var sec = state.doc.sections.filter(function (s) { return at2 >= s.start && at2 < s.end; })[0] || state.doc.sections[0];
      var s0 = Math.max(sec.start, at2 - 60);
      var e0 = Math.min(sec.end, at2 + nq.length + 90);
      var snip = text.slice(s0, e0).replace(/\s+/g, ' ');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'sr-item';
      b.innerHTML = '<span class="sr-title">' + escapeHtml(sec.title) + '</span>' + escapeHtml(snip);
      b.addEventListener('click', function (s, at3) { return function () { jumpTo(s, at3); }; }(sec, at2));
      box.appendChild(b);
    }
    renderLessons(state.doc.sections, currentFilter());
  }

  function jumpTo(sec, at) {
    openSection(sec);
    var probe = normalizeAr(state.doc.text.slice(at, at + 40)).slice(0, 12);
    for (var i = 0; i < state.sentences.length; i++) {
      if (normalizeAr(state.sentences[i].text).indexOf(probe) >= 0) {
        state.sentences[i].el.classList.add('is-match');
        state.sentences[i].el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(function (el) { return function () { el.classList.remove('is-match'); }; }(state.sentences[i].el), 4000);
        return;
      }
    }
  }

  // ============================================================ EXPLANATION

  var SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'عنوان قصير للدرس' },
      key_points: { type: 'array', items: { type: 'string' } },
      explanation: { type: 'string' },
      example: { type: 'string' },
      terms: {
        type: 'array',
        items: {
          type: 'object',
          properties: { term: { type: 'string' }, definition: { type: 'string' } },
          required: ['term', 'definition']
        }
      },
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { q: { type: 'string' }, a: { type: 'string' } },
          required: ['q', 'a']
        }
      }
    },
    required: ['title', 'key_points', 'explanation', 'terms']
  };

  function buildPrompt(text, lang) {
    var langLine = lang === 'ar'
      ? 'اكتب كل الشرح بالعربي الفصيح المبسّط، حتى لو النص إنجليزي.'
      : 'اكتب الشرح بنفس لغة النص المرفق.';
    var deep = settings.depth !== 'normal';
    var steps = deep
      ? '- ابدأ بالفكرة الكبيرة في سطرين: إيه اللي الدرس ده بيقوله أصلاً.\n' +
        '- فسّر ليه بيحصل كده، مش بس إيه اللي بيحصل. السبب والنتيجة.\n' +
        '- قسّم الفكرة لأجزاء واشرح كل جزء في فقرة قصيرة.\n' +
        '- اربط الجزء الجديد باللي قبله في الدرس لو ينفع.\n' +
        '- اقفل بخلاصة سطرين.\n' +
        '- من ٥ لـ٨ فقرات قصيرة.'
      : '- من ٣ لـ٥ فقرات قصيرة، واضح ومباشر.';
    return 'أنت مدرّس خصوصي شاطر، والطالب بيذاكر لوحده وعايز يفهم مش يحفظ.\n' +
      langLine + '\n' +
      'الشروط:\n' +
      '- جمل قصيرة، لأن الشرح هيتقرا بصوت عالي. ممنوع أي ماركداون أو رموز أو نقاط جوه حقل الشرح.\n' +
      '- title: عنوان قصير للدرس (٦ كلمات كحد أقصى).\n' +
      '- key_points: من ٤ لـ٧ نقاط أساسية، كل نقطة جملة واحدة.\n' +
      '- explanation (الشرح المتدرّج):\n' + steps + '\n' +
      '- لو المادة لغة عربية (نص أدبي، قواعد نحو، بلاغة): اقتبس السطر اللي بتشرحه من النص بين «» وبعدين اشرحه، وهات الشاهد من النص نفسه.\n' +
      '- example: مثال واقعي واحد قصير يوضح الفكرة.\n' +
      '- terms: من ٢ لـ٦ مصطلحات مهمة مع تعريف قصير لكل واحد.\n' +
      '- questions: من ٤ لـ٦ أسئلة «اختبر نفسك» تغطي الدرس، وكل سؤال مع إجابة قصيرة في سطر.\n' +
      '- متضيفش معلومات من برّه النص إلا لو لازمة للفهم، ونبّه عليها بكلمة «للتوضيح».\n\n' +
      'النص:\n"""\n' + text + '\n"""';
  }

  function extractText(data) {
    if (!data) return '';
    if (typeof data.output_text === 'string' && data.output_text) return data.output_text;
    var out = [];
    var steps = Array.isArray(data.steps) ? data.steps : [];
    for (var i = 0; i < steps.length; i++) {
      var st = steps[i];
      if (!st || st.type !== 'model_output') continue;
      var content = st.content || [];
      for (var j = 0; j < content.length; j++) {
        var c = content[j];
        if (c && c.type === 'text' && typeof c.text === 'string') out.push(c.text);
      }
    }
    if (!out.length && Array.isArray(data.candidates)) {
      var cands = data.candidates[0] || {};
      var parts = (cands.content && cands.content.parts) || [];
      for (var k = 0; k < parts.length; k++) if (parts[k].text) out.push(parts[k].text);
    }
    return out.join('\n').trim();
  }

  // ============================================ Gemini: self-healing calls

  var gemState = { keyModels: null, keyModelsAt: 0, dead: {}, last: null };
  var failCache = {};

  var MODEL_PREF = [
    'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite',
    'gemini-flash-8b', 'gemini-flash-latest', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'
  ];

  function waitMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function modelFromUrl(url) {
    var m = String(url || '').match(/\/models\/([^:\/]+):generateContent/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function withModel(url, body, model) {
    var u = String(url || '');
    if (u.indexOf(':generateContent') >= 0) u = u.replace(/\/models\/[^:\/]+:generateContent/, '/models/' + encodeURIComponent(model) + ':generateContent');
    var b = body;
    if (b && typeof b.model === 'string') {
      b = {};
      for (var k in body) b[k] = body[k];
      b.model = model;
    }
    return { url: u, body: b };
  }

  function loadDeadModels() {
    try {
      var raw = localStorage.getItem('midad.deadmodels.v1');
      if (!raw) return;
      var d = JSON.parse(raw);
      var now = Date.now();
      for (var k in d) if (d[k] > now) gemState.dead[k] = d[k];
    } catch (e) { /* ignore */ }
  }
  loadDeadModels();
  (function () {
    try {
      var raw = localStorage.getItem('midad.keymodels.v1');
      if (!raw) return;
      var c = JSON.parse(raw);
      if (c && c.names && c.names.length && (Date.now() - (c.at || 0)) < 12 * 3600 * 1000) gemState.keyModels = c.names;
    } catch (e) { /* ignore */ }
  })();

  function modelChain(primary) {
    if (/tts/i.test(primary || '')) return [primary];   // audio models only; a text model cannot answer TTS
    var out = [];
    if (primary) out.push(primary);
    var cand = MODEL_PREF.slice();
    var list = gemState.keyModels;
    if (list && list.length) cand = cand.filter(function (m) { return list.indexOf(m) >= 0; });
    for (var i = 0; i < cand.length; i++) if (out.indexOf(cand[i]) < 0) out.push(cand[i]);
    var now = Date.now();
    var alive = out.filter(function (m) { return !(gemState.dead[m] && gemState.dead[m] > now); });
    if (!alive.length && primary) alive = [primary];
    return alive.slice(0, 4);
  }

  function msToPacificMidnight() {
    try {
      var fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', hour12: false });
      var d = new Date();
      for (var i = 0; i < 26; i++) {
        d = new Date(d.getTime() + 3600000);
        var parts = fmt.formatToParts(d), hour = '';
        for (var j = 0; j < parts.length; j++) if (parts[j].type === 'hour') hour = parts[j].value;
        if (hour === '00' || hour === '24') return Math.max(60000, d.getTime() - Date.now());
      }
    } catch (e) { /* ignore */ }
    return 6 * 3600 * 1000;
  }

  function setModelDead(model) {
    gemState.dead[model] = Date.now() + msToPacificMidnight();
    try { localStorage.setItem('midad.deadmodels.v1', JSON.stringify(gemState.dead)); } catch (e) { /* ignore */ }
  }

  function rawMessage(data) {
    var m = (data && data.error && (data.error.message || data.error.status)) || '';
    return String(m || '').slice(0, 400);
  }

  function classifyGem(status, data) {
    var txt = rawMessage(data);
    if (!status) return 'offline';
    if (status === 401 || status === 403) return 'badkey';
    if (status === 400) {
      if (/API key not valid|API_KEY_INVALID/i.test(txt)) return 'badkey';
      return 'badrequest';
    }
    if (status === 404) return 'nomodel';
    if (status === 429) {
      var q = parseQuotaError(data);
      var id = String((q && q.id) || '');
      var blob = txt + ' ' + id;
      if (/day|daily|per_day|PerDay/i.test(blob)) return 'quota_day';
      return 'rate';
    }
    if (status === 500 || status === 502 || status === 503 || status === 504) return 'overloaded';
    if (status >= 500) return 'overloaded';
    return 'other';
  }

  function apiError(status, data, kind) {
    var raw = rawMessage(data);
    var tail = raw ? ' [' + status + '] ' + raw : '';
    if (kind === 'offline') return 'مفيش نت أو الاتصال اتقطع. اتأكد من الشبكة وجرّب تاني.';
    if (kind === 'badkey') return 'المفتاح مش مقبول عند جوجل. اتأكد إنه مكتوب صح وإن Generative Language API مفعّل عليه، أو حط مفتاح تاني من الإعدادات.' + tail;
    if (kind === 'quota_day') return 'رصيد المفتاح المجاني خلص النهاردة على الموديلات اللي جربتها. بيرجع ' + nextResetLabel() + '. أو حط مفتاح تاني من الإعدادات.' + tail;
    if (kind === 'rate') return 'بعّت طلبات كتير في وقت قصير. استنى نص دقيقة وجرّب تاني.' + tail;
    if (kind === 'overloaded') return 'جوجل مشغولة دلوقتي على كل الموديلات اللي جربتها. جرّب تاني بعد دقيقة، أو حط مفتاح تاني.' + tail;
    if (kind === 'nomodel') return 'الموديل ده مش متاح للمفتاح بتاعك. هجرّب موديل تاني لوحده.' + tail;
    if (kind === 'badrequest') return 'الطلب مرفوض من جوجل. جرّب تاني، ولو كرر نفسه ابعتلي الرسالة اللي في الآخر.' + tail;
    return 'حصل خطأ (' + status + ').' + tail;
  }

  function failKey(primary) { return 'f|' + (primary || '') + '|' + String(settings.key || '').slice(-6); }

  function rememberFail(primary, err) {
    if (!err || !err.kind) return;
    var ttl = 0;
    if (err.kind === 'quota_day') ttl = msToPacificMidnight();
    else if (err.kind === 'overloaded') ttl = 45000;
    else if (err.kind === 'rate') ttl = 20000;
    else if (err.kind === 'offline') ttl = 8000;
    else if (err.kind === 'badkey') ttl = 10 * 60000;
    if (!ttl) return;
    failCache[failKey(primary)] = { kind: err.kind, status: err.status || 0, raw: err.raw || '', until: Date.now() + ttl };
  }

  function recentFail(primary) {
    var f = failCache[failKey(primary)];
    if (!f) return null;
    if (f.until < Date.now()) { delete failCache[failKey(primary)]; return null; }
    return f;
  }

  function postJson(url, body, opts) {
    opts = opts || {};
    var onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () { };
    var primary = modelFromUrl(url) || (body && body.model) || settings.model || '';
    if (!opts.force) {
      var f = recentFail(primary);
      if (f) {
        var ce = new Error(apiError(f.status, null, f.kind) + (f.raw ? ' [' + f.status + '] ' + f.raw : ''));
        ce.kind = f.kind;
        ce.status = f.status;
        ce.cached = true;
        return Promise.reject(ce);
      }
    }
    var chain = modelChain(primary);
    var lastErr = null;
    var sawQuotaDay = false;

    return (async function () {
      for (var i = 0; i < chain.length; i++) {
        var model = chain[i];
        var req = withModel(url, body, model);
        var attempt = 0, delay = 700;
        while (attempt < 3) {
          onStatus({ phase: attempt ? 'retry' : 'try', model: model, index: i, count: chain.length, attempt: attempt });
          var res = null, data = null, netErr = null;
          try {
            res = await fetch(req.url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.key },
              body: JSON.stringify(req.body)
            });
            data = await res.json().catch(function () { return null; });
          } catch (e) { netErr = e; }

          if (netErr) {
            var oe = new Error(apiError(0, null, 'offline'));
            oe.kind = 'offline';
            lastErr = oe;
            attempt++;
            if (attempt < 3) { onStatus({ phase: 'retry', kind: 'offline', model: model, attempt: attempt, index: i, count: chain.length }); await waitMs(delay); delay *= 2; continue; }
            rememberFail(primary, oe);
            throw oe;
          }
          if (res && res.ok) {
            gemState.last = { model: model, at: Date.now(), ok: true };
            return { data: data };
          }
          var kind = classifyGem(res ? res.status : 0, data);
          var err = new Error(apiError(res ? res.status : 0, data, kind));
          err.status = res ? res.status : 0;
          err.kind = kind;
          err.model = model;
          err.raw = rawMessage(data);
          err.retryLegacy = !!(res && (res.status === 400 || res.status === 404));
          if (res && res.status === 429) err.quota = parseQuotaError(data);
          lastErr = err;
          if (kind === 'badkey' || kind === 'badrequest' || kind === 'nomodel') { rememberFail(primary, err); throw err; }
          if (kind === 'quota_day') { sawQuotaDay = true; setModelDead(model); break; }
          attempt++;
          if (attempt < 3) {
            onStatus({ phase: 'retry', kind: kind, model: model, attempt: attempt, index: i, count: chain.length });
            await waitMs(delay + Math.floor(Math.random() * 300));
            delay *= 2;
            continue;
          }
          break;
        }
      }
      if (lastErr) {
        if (sawQuotaDay) {
          var qs = lastErr.status || 429;
          var qe = new Error(apiError(qs, null, 'quota_day') + (lastErr.raw ? ' [' + qs + '] ' + lastErr.raw : ''));
          qe.kind = 'quota_day';
          qe.status = qs;
          qe.raw = lastErr.raw || '';
          rememberFail(primary, qe);
          throw qe;
        }
        rememberFail(primary, lastErr);
        throw lastErr;
      }
      var fe = new Error(apiError(0, null, 'offline'));
      fe.kind = 'offline';
      throw fe;
    })();
  }


  function legacySchema(s) {
    if (Array.isArray(s)) return s.map(legacySchema);
    if (s && typeof s === 'object') {
      var o = {};
      for (var k in s) {
        if (k === 'type' && typeof s[k] === 'string') o[k] = s[k].toUpperCase();
        else if (k === 'properties') {
          o[k] = {};
          for (var p in s[k]) o[k][p] = legacySchema(s[k][p]);
        } else if (k === 'items') o[k] = legacySchema(s[k]);
        else o[k] = s[k];
      }
      return o;
    }
    return s;
  }

  function callApi(prompt, system, opts) {
    var model = settings.model || 'gemini-4-hydrogen';
    bumpQuota('text');
    return postJson(API_URL, {
      model: model,
      input: prompt,
      system_instruction: system,
      generation_config: { max_output_tokens: settings.depth === 'normal' ? 2200 : 3600, thinking_level: 'low' },
      response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA },
      store: false
    }, opts).catch(function (err) {
      if (!err || !err.retryLegacy) throw err;
      // older projects still answer on the classic endpoint
      return postJson('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: system }] },
        generationConfig: { maxOutputTokens: 2600, responseMimeType: 'application/json', responseSchema: legacySchema(SCHEMA) }
      }, opts);
    });
  }

  function parseJson(text) {
    var t = String(text || '').trim();
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var a = t.indexOf('{');
    var b = t.lastIndexOf('}');
    if (a >= 0 && b > a) t = t.slice(a, b + 1);
    return JSON.parse(t);
  }

  function explainSection(sec) {
    if (!settings.key) { renderExplain(sec); return; }
    if (sec.ocr && !docOcrDone(sec)) { toast('اقرا الصفحة الأول من تاب النص.'); return; }
    var text = sectionText(state.doc, sec);
    if (text.length > 16000) text = text.slice(0, 16000) + '\n…';
    var cached = state.explain[sec.id];
    if (cached && cached.text === text) { renderExplain(sec); return; }
    state.explain[sec.id] = { loading: true, text: text };
    renderExplain(sec);

    var system = 'أنت مدرّس خصوصي بيشرح مواد دراسية ببساطة وبالعامية الفصحى. بترجع JSON بس، بدون أي كلام براه.';
    callApi(buildPrompt(text, settings.lang), system).then(function (r) {
      var raw = extractText(r.data);
      if (!raw) throw new Error('جوجل رجّعت رد فاضي. جرّب تاني.');
      var parsed = parseJson(raw);
      state.explain[sec.id] = { text: text, data: parsed, at: Date.now() };
      renderExplain(sec);
    }).catch(function (err) {
      var st = err && err.status;
      if (st === 400 || st === 404) {
        ensureModel().then(function (changed) {
          if (!changed) return false;
          delete state.explain[sec.id];
          explainSection(sec);
          return true;
        });
      }
      state.explain[sec.id] = { text: text, error: (err && err.message) || String(err), status: st || 0 };
      renderExplain(sec);
    });
  }

  function renderExplain(sec) {
    var box = $('#explain-body');
    var copy = $('#btn-copy');
    box.innerHTML = '';
    copy.classList.add('hidden');
    var rb0 = $('#btn-read-explain');
    if (rb0) rb0.classList.add('hidden');
    state.explainList = [];
    state.explainChunks = [];
    if (!sec) { box.innerHTML = '<p class="empty">اختار درس الأول.</p>'; return; }

    var entry = state.explain[sec.id];

    if (sec.ocr && !docOcrDone(sec)) {
      box.innerHTML = '<div class="empty-card"><strong>الصفحة لسه مش مقروءة</strong>اقراها الأول من تاب النص، وبعدها أقدر أشرحها.</div>';
      return;
    }

    if (!settings.key) {
      box.innerHTML =
        '<div class="empty-card">' +
        '<strong>الشرح محتاج مفتاح Gemini</strong>' +
        'كل حاجة تانية شغالة من غيره: النص، التقسيم، والقراءة بالصوت. بس التلخيص والشرح محتاجين موديل.' +
        '<ol>' +
        '<li>افتح <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener">aistudio.google.com/app/apikey</a> بحساب جوجل.</li>' +
        '<li>دوس «Create API key» واختار أي مشروع (أو خليه ينشئ واحد).</li>' +
        '<li>انسخ المفتاح وحطه في الإعدادات هنا.</li>' +
        '</ol>' +
        '<button type="button" class="btn btn-primary" id="btn-open-settings">افتح الإعدادات</button>' +
        '<p class="muted small" style="margin:10px 0 0">المفتاح بيتخزن في المتصفح ده بس، ومش بيتبعت لأي حاجة غير جوجل.</p>' +
        '</div>';
      var b = $('#btn-open-settings');
      if (b) b.addEventListener('click', openSettings);
      return;
    }

    if (!entry) {
      box.innerHTML = '<div class="empty-card"><strong>لسه مفيش شرح للدرس ده</strong>' +
        'دوس «اشرحلي الدرس» وهتلاقي عنوان، نقاط أساسية، شرح مبسّط، ومصطلحات — وتقدر تسمعه.' +
        '</div>';
      return;
    }

    if (entry.loading) {
      box.innerHTML = '<p><span class="spinner"></span>بجهّز الشرح…</p>';
      return;
    }

    if (entry.error) {
      box.innerHTML = '<p class="err">' + escapeHtml(entry.error) + '</p>' +
        '<div class="row" style="margin-top:12px">' +
        '<button type="button" class="btn btn-soft small" id="btn-retry">جرّب تاني</button>' +
        '<button type="button" class="btn btn-ghost small" id="btn-open-settings2">الإعدادات</button>' +
        '</div>';
      $('#btn-retry').addEventListener('click', function () { delete state.explain[sec.id]; explainSection(sec); });
      $('#btn-open-settings2').addEventListener('click', openSettings);
      return;
    }

    var d = entry.data || {};
    var html = '';
    if (d.title) {
      var h = document.createElement('h3');
      h.className = 'exp-title';
      h.textContent = d.title;
      box.appendChild(h);
      state.explainList.push({ text: d.title, el: h });
      state.explainChunks.push({ el: h, text: d.title, sentences: [{ text: d.title, el: h }], kind: 'explain', active: -1 });
    }
    if (Array.isArray(d.key_points) && d.key_points.length) {
      var block = document.createElement('div');
      block.className = 'exp-block';
      block.innerHTML = '<span class="exp-label">النقاط الأساسية</span>';
      var ul = document.createElement('ul');
      ul.className = 'exp-points';
      d.key_points.forEach(function (p) {
        var li = document.createElement('li');
        li.textContent = p;
        ul.appendChild(li);
        state.explainList.push({ text: p, el: li });
        state.explainChunks.push({ el: li, text: p, sentences: [{ text: p, el: li }], kind: 'explain', active: -1 });
      });
      block.appendChild(ul);
      box.appendChild(block);
    }
    if (d.explanation) {
      var blk = document.createElement('div');
      blk.className = 'exp-block';
      blk.innerHTML = '<span class="exp-label">الشرح</span>';
      var wrap = document.createElement('div');
      wrap.className = 'exp-text';
      String(d.explanation).split(/\n{2,}/).forEach(function (para) {
        var p = document.createElement('p');
        var sents = splitSentences(para.replace(/\s*\n\s*/g, ' '));
        var chunk = { el: p, text: para.replace(/\s*\n\s*/g, ' '), sentences: [], kind: 'explain', active: -1 };
        sents.forEach(function (s) {
          var sp = document.createElement('span');
          sp.className = 'sent';
          sp.textContent = s;
          p.appendChild(sp);
          p.appendChild(document.createTextNode(' '));
          state.explainList.push({ text: s, el: sp });
          chunk.sentences.push({ text: s, el: sp });
        });
        if (sents.length) { wrap.appendChild(p); state.explainChunks.push(chunk); }
      });
      blk.appendChild(wrap);
      box.appendChild(blk);
    }
    if (d.example) {
      var eb = document.createElement('div');
      eb.className = 'exp-block';
      eb.innerHTML = '<span class="exp-label">مثال</span>';
      var ep = document.createElement('p');
      ep.className = 'exp-example';
      ep.textContent = d.example;
      eb.appendChild(ep);
      box.appendChild(eb);
      state.explainChunks.push({ el: ep, text: d.example, sentences: [{ text: d.example, el: ep }], kind: 'explain', active: -1 });
    }
    if (Array.isArray(d.terms) && d.terms.length) {
      var tb = document.createElement('div');
      tb.className = 'exp-block';
      tb.innerHTML = '<span class="exp-label">مصطلحات</span>';
      var dl = document.createElement('dl');
      dl.className = 'terms';
      d.terms.forEach(function (t) {
        if (!t || !t.term) return;
        var row = document.createElement('div');
        row.className = 'term';
        var dt = document.createElement('dt');
        dt.textContent = t.term;
        var dd = document.createElement('dd');
        dd.textContent = t.definition || '';
        row.appendChild(dt);
        row.appendChild(dd);
        dl.appendChild(row);
        var termText = t.term + ': ' + (t.definition || '');
        state.explainList.push({ text: termText, el: row });
        state.explainChunks.push({ el: row, text: termText, sentences: [{ text: termText, el: row }], kind: 'explain', active: -1 });
      });
      tb.appendChild(dl);
      box.appendChild(tb);
    }
    if (Array.isArray(d.questions) && d.questions.length) {
      var qb = document.createElement('div');
      qb.className = 'exp-block';
      qb.innerHTML = '<span class="exp-label">اختبر نفسك</span>';
      var qa = document.createElement('div');
      qa.className = 'qa';
      d.questions.forEach(function (item) {
        if (!item || !item.q) return;
        var det = document.createElement('details');
        var sm = document.createElement('summary');
        sm.textContent = item.q;
        var an = document.createElement('p');
        an.textContent = item.a || '';
        det.appendChild(sm);
        det.appendChild(an);
        qa.appendChild(det);
        state.explainChunks.push({ el: det, text: item.q + (item.a ? '. الإجابة: ' + item.a : ''), sentences: [{ text: item.q, el: sm }], kind: 'explain', active: -1 });
      });
      qb.appendChild(qa);
      box.appendChild(qb);
    }
    var readBtn = $('#btn-read-explain');
    if (readBtn) {
      readBtn.classList.remove('hidden');
      readBtn.onclick = function () { ttsStart(state.explainChunks, 'explain', 0); };
    }
    copy.classList.remove('hidden');
    copy.onclick = function () {
      var plain = (d.title ? d.title + '\n\n' : '') +
        (Array.isArray(d.key_points) ? 'النقاط الأساسية:\n' + d.key_points.map(function (p) { return '• ' + p; }).join('\n') + '\n\n' : '') +
        (d.explanation ? 'الشرح:\n' + d.explanation + '\n\n' : '') +
        (Array.isArray(d.terms) && d.terms.length ? 'مصطلحات:\n' + d.terms.map(function (t) { return '• ' + t.term + ': ' + (t.definition || ''); }).join('\n') : '');
      if (navigator.clipboard) navigator.clipboard.writeText(plain).then(function () { toast('اتنسخ.'); });
    };
  }

  // ==================================================================== UI

  function setPane(name) {
    var panes = document.querySelectorAll('.pane');
    var full = (name === 'home' || name === 'chat' || name === 'weak' || name === 'sessions');
    for (var i = 0; i < panes.length; i++) {
      var p = panes[i];
      var isFull = p.classList.contains('pane-full');
      if (full) p.classList.toggle('hidden', !(isFull && p.dataset.pane === name));
      else if (isFull) p.classList.add('hidden');
      else p.classList.toggle('hidden', window.innerWidth < 900 && p.dataset.pane !== name);
    }
    var tabs = document.querySelectorAll('.tab');
    for (var j = 0; j < tabs.length; j++) tabs[j].classList.toggle('is-active', tabs[j].dataset.pane === name);
  }

  var SAMPLE_TEXT = 'الخلية هي أصغر وحدة تركيبية ووظيفية في جسم الكائن الحي. وجواها نواة فيها المادة الوراثية.';

  function sampleVoice(name) {
    settings.ttsVoice = name;
    $('#tts-voice').value = name;
    markVoiceRows();
    saveSettings();
    applyVoiceForm();
    if (!settings.key) {
      toast('العينة دي بصوت الجهاز — صوت Gemini محتاج المفتاح.', 5000);
      settings.voiceEngine = 'device';
    } else {
      settings.voiceEngine = 'gemini';
    }
    tts.disabled = false;
    ttsStart([{ text: SAMPLE_TEXT, el: null, sentences: [], active: -1 }], 'sample', 0);
  }

  function markVoiceRows() {
    var rows = document.querySelectorAll('.voice-row');
    for (var i = 0; i < rows.length; i++) rows[i].classList.toggle('is-on', rows[i].dataset.voice === settings.ttsVoice);
  }

  function fillVoiceControls() {
    var list = $('#voice-list');
    list.innerHTML = '';
    for (var i = 0; i < GEMINI_VOICES.length; i++) {
      (function (v) {
        var row = document.createElement('div');
        row.className = 'voice-row' + (v[0] === settings.ttsVoice ? ' is-on' : '');
        row.dataset.voice = v[0];
        var name = document.createElement('span');
        name.className = 'v-name';
        name.textContent = v[1];
        var play = document.createElement('button');
        play.type = 'button';
        play.className = 'v-play';
        play.textContent = '▶';
        play.setAttribute('aria-label', 'اسمع عينة ' + v[0]);
        play.addEventListener('click', function (ev) {
          ev.stopPropagation();
          sampleVoice(v[0]);
        });
        row.appendChild(name);
        row.appendChild(play);
        row.addEventListener('click', function () {
          settings.ttsVoice = v[0];
          $('#tts-voice').value = v[0];
          markVoiceRows();
          saveSettings();
        });
        list.appendChild(row);
      })(GEMINI_VOICES[i]);
    }
    $('#tts-voice').value = settings.ttsVoice || 'Kore';
    $('#tts-model').value = settings.ttsModel || 'gemini-3.8-flash-tts';
    $('#tts-accent').value = settings.ttsAccent || 'auto';
    if ($('#depth')) $('#depth').value = settings.depth || 'deep';
    var eng = settings.voiceEngine === 'device' ? 'device' : 'gemini';
    document.getElementById(eng === 'gemini' ? 'eng-gemini' : 'eng-device').checked = true;
    updateEngineNote();
    quota.resetLabel = nextResetLabel();
    renderQuotaNote();
    idbCount().then(function (n) {
      $('#audio-cache-note').textContent = n ? (n + ' فقرة صوت محفوظة على الجهاز، مش هتتكلف طلبات تاني.') : 'مفيش أصوات محفوظة لسه.';
    });
  }

  function updateEngineNote() {
    var eng = document.querySelector('input[name="engine"]:checked');
    var isGem = !eng || eng.value === 'gemini';
    $('#engine-note').textContent = isGem
      ? 'صوت Gemini: جودة عالية، شغال بمفتاحك، ومجاني في الطبقة المجانية. اللهجة بتتحدد من نص المادة + اختيار «النطق» تحت؛ أصوات جوجل نفسها مش مخصصة لمصر، بس الموديل بيدعم النطق المصري.'
      : 'صوت الجهاز: مجاني من غير أي حد، بس جودته على حسب صوت العربي المتسطّب على الجهاز.';
    $('#tts-voice').disabled = !isGem;
    $('#tts-model').disabled = !isGem;
    $('#tts-accent').disabled = !isGem;
  }

  function applyVoiceForm() {
    var eng = document.querySelector('input[name="engine"]:checked');
    settings.voiceEngine = eng ? eng.value : 'gemini';
    settings.ttsVoice = $('#tts-voice').value || 'Kore';
    settings.ttsModel = $('#tts-model').value || 'gemini-3.8-flash-tts';
    settings.ttsAccent = $('#tts-accent').value || 'auto';
    if ($('#depth')) settings.depth = $('#depth').value || 'deep';
    saveSettings();
  }

  function openSettings() {
    $('#api-key').value = settings.key || '';
    $('#model').value = settings.model;
    if (!$('#model').value) $('#model').value = 'gemini-4-hydrogen';
    $('#lang').value = settings.lang;
    fillVoiceControls();
    $('#key-state').textContent = settings.key ? 'مفتاح محفوظ (…' + settings.key.slice(-4) + ')' : 'مفيش مفتاح محفوظ';
    var dlg = $('#settings');
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  function showProgress(p, total) {
    $('#progress').classList.remove('hidden');
    var pct = total ? Math.round((p / total) * 100) : 0;
    $('#progress-fill').style.width = pct + '%';
    $('#progress-text').textContent = 'بستخرج النص… صفحة ' + p + ' من ' + total;
  }

  function hideProgress() { $('#progress').classList.add('hidden'); $('#progress-fill').style.width = '0%'; }

  function handleFile(file) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast('الملف لازم يكون PDF.'); return; }
    if (file.size > 60 * 1024 * 1024) { toast('الملف كبير أوي (أكتر من ٦٠ ميجا).'); return; }
    showProgress(0, 0);
    extractPdf(file, showProgress, 4).then(function (probe) {
      if (looksLikeOcrDoc(probe.pages)) return { pages: probe.pages, pageCount: probe.pageCount, ocr: true };
      return extractPdf(file, showProgress).then(function (full) {
        return { pages: full.pages, pageCount: full.pageCount, ocr: false };
      });
    }).then(function (r) {
      var ocr = !!r.ocr;
      var doc = buildDoc(file.name.replace(/\.pdf$/i, ''), r.pages, r.pageCount);
      doc.fileBlob = file;
      hideProgress();
      if (ocr) {
        doc.ocr = true;
        doc.ocrModel = settings.ocrModel || settings.model || '';
        doc.ocrCache = {};
        doc.sections = ocrSections(r.pageCount);
        doc.text = '';
        doc.lines = [];
        toast('نص الملف ده مش سليم (الخطوط مخرّبة)، فهقراه من صور الصفحات بالموديل. كل صفحة بتتحول مرة واحدة وبتتخزن عندك.', 7000);
        openDoc(doc);
        return;
      }
      if (words(doc.text) < 20) {
        toast('مفيش نص مقروء في الملف ده — غالباً مصوّر. الصق النص من تحت.');
        return;
      }
      openDoc(doc);
    }).catch(function (err) {
      hideProgress();
      toast(err && err.message ? err.message : 'مش قادر أقرا الملف ده.');
    });
  }

  function handlePaste() {
    var txt = ($('#paste-text').value || '').trim();
    if (words(txt) < 20) { toast('النص قصير أوي.'); return; }
    var name = ($('#paste-title').value || '').trim() || 'نص ملصوق';
    try { txt = txt.normalize('NFKC'); } catch (e) { /* ignore */ }
    var pages = [txt.split(/\n{2,}/).map(function (p) { return { text: p.replace(/\s*\n\s*/g, ' ').trim(), size: 12 }; }).filter(function (l) { return l.text; })];
    var doc = buildDoc(name, pages, 0);
    doc.pageCount = 0;
    openDoc(doc);
  }

  function makeRangeSection() {
    var a = parseInt($('#range-from').value, 10);
    var b = parseInt($('#range-to').value, 10);
    if (!a || !b || b < a) { toast('اكتب رقمين صح: من كام لإيه.'); return; }
    var maxPage = state.doc.pageCount || 0;
    if (maxPage && (a > maxPage || b > maxPage)) { toast('الملف فيه ' + maxPage + ' صفحة بس.'); return; }
    var start = -1, end = -1;
    for (var i = 0; i < state.doc.lines.length; i++) {
      var L = state.doc.lines[i];
      if (L.page >= a && L.page <= b) {
        if (start < 0) start = L.start;
        end = L.end;
      }
    }
    if (start < 0) { toast('مفيش صفحات بالأرقام دي.'); return; }
    var sec = makeSection(state.doc, start, end, a === b ? ('صفحة ' + a) : ('صفحات ' + a + '–' + b));
    sec.id = 'range-' + a + '-' + b;
    state.doc.sections.push(sec);
    openSection(sec);
    toast('عملت درس من الصفحات دي.');
  }

  // ================================================================== INIT

  function init() {
    loadSettings();

    // upload
    var fileInput = $('#file');
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
      fileInput.value = '';
    });
    var drop = $('#drop');
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
    });
    drop.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleFile(f);
    });
    $('#btn-paste').addEventListener('click', handlePaste);

    initStudy();

    // saved doc
    var saved = loadSavedDoc();
    if (saved && saved.doc) {
      $('#resume').classList.remove('hidden');
      $('#resume-name').textContent = saved.doc.name || 'مادة';
      var when = new Date(Number(localStorage.getItem(LS_DOC) ? JSON.parse(localStorage.getItem(LS_DOC)).savedAt : Date.now()));
      $('#resume-meta').textContent = saved.doc.sections.length + ' درس · ' + (saved.doc.pageCount ? saved.doc.pageCount + ' صفحة · ' : '') +
        'آخر مرة ' + when.toLocaleDateString('ar-EG');
      $('#btn-resume').addEventListener('click', function () {
        openDoc(saved.doc, saved.sectionId);
        if (saved.doc.ocr) hydrateOcrDoc(saved.doc);
      });
    }

    // work screen
    var modeBtn = $('#btn-mode');
    if (modeBtn) modeBtn.addEventListener('click', function () {
      setDocMode(state.doc && state.doc.ocr ? 'text' : 'ocr');
    });
    $('#btn-newfile').addEventListener('click', function () {
      ttsStop(true);
      $('#screen-work').classList.add('hidden');
      $('#screen-upload').classList.remove('hidden');
      var again = loadSavedDoc();
      if (again) $('#resume').classList.remove('hidden');
    });
    $('#search').addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(doSearch, 180);
    });
    $('#btn-range').addEventListener('click', makeRangeSection);
    $('#reader-body').addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('.p-act') : null;
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      var text = state.paraTexts[Number(btn.dataset.pi)] || '';
      if (!text) return;
      var labels = { explain: 'شرح الفقرة', summary: 'تلخيص الفقرة', map: 'خريطة ذهنية' };
      runFocus(btn.dataset.act, text, labels[btn.dataset.act] || '');
    });
    $('#btn-explain').addEventListener('click', function () { if (state.section) explainSection(state.section); setPaneIfMobile('explain'); });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { setPane(t.dataset.pane); });
    });
    window.addEventListener('resize', function () { setPane(currentPaneName()); });

    // player
    $('#btn-play').addEventListener('click', function () {
      if (tts.playing) {
        if (tts.engine === 'gemini' && tts.audio) {
          try { tts.audio.pause(); } catch (e) { /* ignore */ }
        } else {
          ttsStop(true);
        }
        tts.playing = false;
        tts.paused = true;
        updatePlayer();
        return;
      }
      if (tts.paused && tts.list.length) {
        tts.paused = false;
        tts.playing = true;
        if (tts.engine === 'gemini' && tts.audio && tts.audio.src) {
          tts.audio.play().catch(function () { playGemini(); });
        } else {
          speakCurrent();
        }
        updatePlayer();
        return;
      }
      var isExplain = currentPaneName() === 'explain' && state.explainChunks.length;
      if (isExplain) ttsStart(state.explainChunks, 'explain', 0);
      else ttsStart(state.chunks, 'text', 0);
    });
    $('#btn-stop').addEventListener('click', function () { ttsStop(false); updatePlayer(); });
    $('#rate').addEventListener('change', function () {
      settings.rate = Number($('#rate').value) || 1;
      saveSettings();
      if (tts.engine === 'gemini' && tts.audio) { tts.audio.playbackRate = settings.rate; return; }
      if (tts.playing) { var i = tts.i; var l = tts.list; var k = tts.kind; ttsStart(l, k, i); }
    });
    $('#voice').addEventListener('change', function () {
      settings.voice = $('#voice').value;
      saveSettings();
      tts.voice = pickVoice();
    });
    $('#rate').value = String(settings.rate || 1);
    if (window.speechSynthesis) {
      fillVoices();
      window.speechSynthesis.onvoiceschanged = fillVoices;
      setTimeout(fillVoices, 400);
    }

    // settings dialog
    $('#btn-settings').addEventListener('click', openSettings);
    $('#btn-save-settings').addEventListener('click', function () {
      settings.key = ($('#api-key').value || '').trim();
      settings.model = $('#model').value || 'gemini-4-hydrogen';
      settings.lang = $('#lang').value;
      applyVoiceForm();
      saveSettings();
      $('#key-state').textContent = settings.key ? 'مفتاح محفوظ (…' + settings.key.slice(-4) + ')' : 'مفيش مفتاح محفوظ';
      toast('اتحفظ.');
      if (state.section) {
        var entry = state.explain[state.section.id];
        if (!entry || entry.error || !entry.data) renderExplain(state.section);
      }
    });
    document.querySelectorAll('input[name="engine"]').forEach(function (r) {
      r.addEventListener('change', updateEngineNote);
    });
    $('#btn-sample').addEventListener('click', function () {
      applyVoiceForm();
      tts.disabled = false;
      var wasEngine = settings.voiceEngine;
      if (!settings.key) {
        toast('العينة دي بصوت الجهاز — صوت Gemini محتاج المفتاح.');
        settings.voiceEngine = 'device';
      }
      ttsStart([{ text: 'الخلية هي أصغر وحدة تركيبية ووظيفية في جسم الكائن الحي. وكل خلية جواها نواة فيها المادة الوراثية.', el: null, sentences: [], active: -1 }], 'sample', 0);
      settings.voiceEngine = wasEngine;
    });
    $('#btn-clear-audio').addEventListener('click', function () {
      idbClear().then(function () {
        tts.pending = {};
        $('#audio-cache-note').textContent = 'مفيش أصوات محفوظة لسه.';
        toast('الأصوات المحفوظة اتمسحت.');
      });
    });
    $('#btn-clear-key').addEventListener('click', function () {
      settings.key = '';
      $('#api-key').value = '';
      $('#key-state').textContent = 'مفيش مفتاح محفوظ';
      saveSettings();
      if (state.section) renderExplain(state.section);
      toast('المفتاح اتمسح.');
    });

    setPane('reader');
    updatePlayer();
  }

  function currentPaneName() {
    var active = document.querySelector('.tab.is-active');
    return active ? active.dataset.pane : 'reader';
  }


  // ================================================== STUDY: home, chat, quiz, weak points

  var LS_STATS = 'midad.stats.v1';
  var LS_SESS = 'midad.sessions.v1';

  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function loadJson(k, def) {
    try { var r = localStorage.getItem(k); return r ? JSON.parse(r) : def; } catch (e) { return def; }
  }
  function saveJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* quota */ } }

  var stats = (function () {
    var s = loadJson(LS_STATS, null);
    if (!s || typeof s !== 'object') s = {};
    if (!s.days) s.days = {};
    if (!s.weak) s.weak = {};
    if (!s.lessons) s.lessons = {};
    return s;
  })();
  function saveStats() { saveJson(LS_STATS, stats); }

  function touchDay(kind) {
    var k = dayKey();
    var d = stats.days[k] || { chat: 0, quiz: 0, read: 0 };
    d[kind] = (d[kind] || 0) + 1;
    stats.days[k] = d;
    saveStats();
    renderHome();
  }

  function streakDays() {
    var n = 0, d = new Date();
    for (var i = 0; i < 400; i++) {
      var row = stats.days[dayKey(d)];
      if (row && (row.chat || row.quiz || row.read)) { n++; }
      else if (i > 0) { break; }
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  function bookKey(doc) { return (doc && doc.name ? doc.name : '') + '|' + (doc && doc.pageCount ? doc.pageCount : 0); }
  function lessonKey(doc, sec) { return bookKey(doc) + '|' + (sec && sec.id ? sec.id : ''); }
  function markStudied(doc, sec) {
    if (!doc || !sec) return;
    stats.lessons[lessonKey(doc, sec)] = Date.now();
    saveStats();
  }
  function studiedCount(doc) {
    if (!doc || !doc.sections) return 0;
    var n = 0;
    for (var i = 0; i < doc.sections.length; i++) if (stats.lessons[lessonKey(doc, doc.sections[i])]) n++;
    return n;
  }
  function progressPct(doc) {
    if (!doc || !doc.sections || !doc.sections.length) return 0;
    return Math.round(studiedCount(doc) / doc.sections.length * 100);
  }

  function weakAdd(doc, page, label, q, correct) {
    if (!doc || !page) return;
    var k = bookKey(doc) + '|' + page;
    var w = stats.weak[k] || { page: page, label: label || ('صفحة ' + page), wrong: 0, right: 0, samples: [], at: 0 };
    if (correct) w.right++; else { w.wrong++; if (q && w.samples.length < 6) w.samples.push(q); }
    w.at = Date.now();
    stats.weak[k] = w;
    saveStats();
  }
  function weakList(doc) {
    var out = [];
    for (var k in stats.weak) {
      var w = stats.weak[k];
      if (!w || !w.wrong) continue;
      if (doc && k.indexOf(bookKey(doc) + '|') !== 0) continue;
      out.push(w);
    }
    out.sort(function (a, b) { return (b.wrong - b.right) - (a.wrong - a.right); });
    return out;
  }

  // ---------------------------------------------------------- page ranges

  function arDigits(s) {
    return String(s || '')
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  }

  function parseRange(text, doc, sec) {
    var t = arDigits(text);
    var m = t.match(/(\d+)\s*(?:-|–|—|to|ل|إلى|الى|لـ|حتى|لغاية)\s*(\d+)/);
    if (m) return { from: Math.max(1, +m[1]), to: Math.max(1, +m[2]) };
    var s = t.match(/(?:صفحة|صفحه|صفحات|درس|الدرس|جزء|ص)\s*(?:رقم\s*)?(\d+)/);
    if (s) return { from: +s[1], to: +s[1] };
    var any = t.match(/\d+/);
    if (any) return { from: +any[0], to: +any[0] };
    var cur = sec && sec.page ? sec.page : 1;
    if (/الجاي|اللي بعد|التالية|التالي|بعدها|الجديدة/.test(t)) return { from: cur + 1, to: cur + 2 };
    return { from: cur, to: cur };
  }

  function sectionsInRange(doc, from, to) {
    var out = [];
    if (!doc || !doc.sections) return out;
    for (var i = 0; i < doc.sections.length; i++) {
      var s = doc.sections[i];
      var a = s.pageFrom || s.page || 0;
      var b = s.pageTo || s.page || a;
      if (b >= from && a <= to) out.push(s);
    }
    return out;
  }

  function rangeLabel(from, to) { return from === to ? ('صفحة ' + from) : ('صفحات ' + from + '–' + to); }

  function rangeText(doc, secs) {
    var parts = [];
    for (var i = 0; i < secs.length; i++) {
      var t = sectionText(doc, secs[i]);
      if (t && t.trim()) parts.push(t.trim());
    }
    return parts.join('\n\n');
  }

  // ---------------------------------------------------------- chat state

  var chatState = { msgs: [], mode: 'explain', sid: '', at: 0 };
  var chatForce = false;

  function sessionsAll() { return loadJson(LS_SESS, {}); }
  function sessionsOf(doc) {
    var all = sessionsAll();
    var list = all[bookKey(doc)];
    return Array.isArray(list) ? list : [];
  }
  function saveChat(doc) {
    if (!doc || !chatState.msgs.length) return;
    var all = sessionsAll();
    var list = all[bookKey(doc)] || [];
    var rec = { id: chatState.sid || ('s' + Date.now()), at: chatState.at || Date.now(), msgs: chatState.msgs };
    var found = false;
    for (var i = 0; i < list.length; i++) if (list[i].id === rec.id) { list[i] = rec; found = true; }
    if (!found) list.unshift(rec);
    all[bookKey(doc)] = list.slice(0, 30);
    saveJson(LS_SESS, all);
    chatState.sid = rec.id;
  }

  var MODES = [
    { id: 'explain', label: 'شرح', verb: 'اشرح' },
    { id: 'summary', label: 'تلخيص', verb: 'لخّص' },
    { id: 'quiz', label: 'كويز', verb: 'اعمل كويز على' },
    { id: 'essay', label: 'أسئلة مقالية', verb: 'أسئلة مقالية على' },
    { id: 'cards', label: 'فلاش كاردز', verb: 'فلاش كاردز على' },
    { id: 'map', label: 'خريطة ذهنية', verb: 'خريطة ذهنية على' }
  ];

  function modeById(id) {
    for (var i = 0; i < MODES.length; i++) if (MODES[i].id === id) return MODES[i];
    return MODES[0];
  }

  function chatChips() {
    var host = $('#chat-modes');
    if (!host) return;
    host.innerHTML = '';
    for (var i = 0; i < MODES.length; i++) {
      (function (m) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip' + (chatState.mode === m.id ? ' is-on' : '');
        b.textContent = m.label;
        b.addEventListener('click', function () {
          chatState.mode = m.id;
          chatChips();
          var sec = state.section;
          var p = sec && sec.page ? sec.page : 1;
          $('#chat-input').value = m.verb + ' صفحة ' + p;
          $('#chat-input').focus();
        });
        host.appendChild(b);
      })(MODES[i]);
    }
  }

  function chatEmpty() {
    var sec = state.section;
    var page = sec && sec.page ? sec.page : 1;
    var title = sec ? sec.title : 'الكتاب';
    return '<div class="chat-hello">' +
      '<div class="chat-hello-icon">✦</div>' +
      '<h3>ابدأ من ' + escapeHtml(title) + '</h3>' +
      '<p class="muted small">اسأل عن أي صفحة أو نطاق صفحات، والشرح هيكون من الكتاب نفسه. اختار وضع من تحت أو اكتب سؤالك.</p>' +
      '<div class="chat-quick">' +
      '<button type="button" class="btn btn-soft small" data-quick="explain">اشرح صفحة ' + page + '</button>' +
      '<button type="button" class="btn btn-ghost small" data-quick="next">الصفحة الجاية</button>' +
      '<button type="button" class="btn btn-ghost small" data-quick="quiz">كويز سريع</button>' +
      '</div></div>';
  }

  function chatRender() {
    var log = $('#chat-log');
    if (!log) return;
    log.innerHTML = '';
    if (!chatState.msgs.length) {
      log.innerHTML = chatEmpty();
      var qs = log.querySelectorAll('[data-quick]');
      for (var q = 0; q < qs.length; q++) {
        qs[q].addEventListener('click', function (ev) {
          var kind = ev.currentTarget.dataset.quick;
          var sec = state.section;
          var page = sec && sec.page ? sec.page : 1;
          if (kind === 'next') { chatState.mode = 'explain'; chatAsk('اشرح الصفحة ' + (page + 1)); return; }
          chatState.mode = kind;
          chatChips();
          chatAsk(modeById(kind).verb + ' صفحة ' + page);
        });
      }
      return;
    }
    for (var i = 0; i < chatState.msgs.length; i++) {
      var m = chatState.msgs[i];
      var wrap = document.createElement('div');
      wrap.dataset.idx = String(i);
      if (m.role === 'user') {
        wrap.className = 'chat-msg chat-user';
        wrap.innerHTML = '<div class="bubble">' + escapeHtml(m.text) + '</div>';
      } else {
        wrap.className = 'chat-msg chat-ai';
        wrap.innerHTML = renderAnswer(m);
      }
      log.appendChild(wrap);
      if (m.role === 'ai' && m.kind === 'quiz' && m.data && m.data.questions) {
        renderQuizInto(wrap, m);
      }
      if (m.role === 'ai' && m.kind === 'map' && m.data) {
        var host = wrap.querySelector('.map-wrap');
        if (host) renderMindMap(host, m.data);
      }
      if (m.role === 'ai' && m.kind === 'cards' && m.data && m.data.cards) {
        var cs = wrap.querySelectorAll('.fcard');
        for (var c = 0; c < cs.length; c++) {
          cs[c].addEventListener('click', function (ev) { ev.currentTarget.classList.toggle('is-flipped'); });
        }
      }
    }
    log.scrollTop = log.scrollHeight;
  }

  function renderAnswer(m) {
    if (m.error) {
      return '<div class="ai-card ai-error"><strong>' + escapeHtml(m.errorTitle || 'مش قادر أكمل') + '</strong><p>' + escapeHtml(m.error) + '</p>' +
        (m.errorRaw ? '<details class="err-det"><summary>تفاصيل من جوجل</summary><p class="err-raw">' + escapeHtml(m.errorRaw) + '</p></details>' : '') +
        '<div class="row"><button type="button" class="btn btn-soft small" data-retry="1">جرّب تاني</button></div></div>';
    }
    if (m.loading) return '<div class="ai-card"><p><span class="spinner"></span> ' + escapeHtml(m.label || 'بجهّز…') + '</p></div>';
    var d = m.data || {};
    if (m.kind === 'explain') {
      var h = '<div class="ai-card"><div class="ai-head"><span class="ai-tag">شرح · ' + escapeHtml(m.range || '') + '</span>' +
        '<button type="button" class="btn btn-ghost small" data-read="1">اقرا</button></div>';
      if (d.title) h += '<h3 class="ai-title">' + escapeHtml(d.title) + '</h3>';
      if (d.key_points && d.key_points.length) {
        h += '<ul class="ai-points">';
        for (var i = 0; i < d.key_points.length; i++) h += '<li>' + escapeHtml(d.key_points[i]) + '</li>';
        h += '</ul>';
      }
      if (d.explanation) {
        var ps = String(d.explanation).split(/\n+/).filter(function (x) { return x.trim(); });
        h += '<div class="ai-text">';
        for (var j = 0; j < ps.length; j++) h += '<p>' + escapeHtml(ps[j].trim()) + '</p>';
        h += '</div>';
      }
      if (d.example) h += '<p class="ai-eg"><strong>مثال: </strong>' + escapeHtml(d.example) + '</p>';
      if (d.terms && d.terms.length) {
        h += '<div class="ai-terms">';
        for (var t = 0; t < d.terms.length; t++) h += '<div class="ai-term"><strong>' + escapeHtml(d.terms[t].term || '') + '</strong><span>' + escapeHtml(d.terms[t].definition || '') + '</span></div>';
        h += '</div>';
      }
      if (d.questions && d.questions.length) {
        h += '<details class="ai-q"><summary>اختبر نفسك (' + d.questions.length + ')</summary>';
        for (var k = 0; k < d.questions.length; k++) {
          h += '<div class="ai-qrow"><p class="q">' + escapeHtml(d.questions[k].q || '') + '</p><p class="a">' + escapeHtml(d.questions[k].a || '') + '</p></div>';
        }
        h += '</details>';
      }
      return h + '</div>';
    }
    if (m.kind === 'summary') {
      var s2 = '<div class="ai-card"><div class="ai-head"><span class="ai-tag">تلخيص · ' + escapeHtml(m.range || '') + '</span>' +
        '<button type="button" class="btn btn-ghost small" data-read="1">اقرا</button></div>';
      if (d.title) s2 += '<h3 class="ai-title">' + escapeHtml(d.title) + '</h3>';
      if (d.points && d.points.length) {
        s2 += '<ul class="ai-points">';
        for (var p2 = 0; p2 < d.points.length; p2++) s2 += '<li>' + escapeHtml(d.points[p2]) + '</li>';
        s2 += '</ul>';
      }
      if (d.summary) s2 += '<div class="ai-text"><p>' + escapeHtml(d.summary) + '</p></div>';
      return s2 + '</div>';
    }
    if (m.kind === 'quiz') {
      return '<div class="ai-card"><div class="ai-head"><span class="ai-tag">كويز · ' + escapeHtml(m.range || '') + '</span>' +
        '<span class="ai-score" data-score></span></div><div class="quiz-host"></div></div>';
    }
    if (m.kind === 'essay') {
      var e = '<div class="ai-card"><div class="ai-head"><span class="ai-tag">أسئلة مقالية · ' + escapeHtml(m.range || '') + '</span></div>';
      var qs2 = d.questions || [];
      for (var z = 0; z < qs2.length; z++) {
        e += '<div class="ai-qrow"><p class="q">' + escapeHtml(qs2[z].q || '') + '</p>' +
          '<details><summary>الإجابة النموذجية</summary><p class="a">' + escapeHtml(qs2[z].model_answer || '') + '</p></details></div>';
      }
      return e + '</div>';
    }
    if (m.kind === 'cards') {
      var c2 = '<div class="ai-card"><div class="ai-head"><span class="ai-tag">فلاش كاردز · ' + escapeHtml(m.range || '') + '</span></div><div class="cards-grid">';
      var cards = d.cards || [];
      for (var v = 0; v < cards.length; v++) {
        c2 += '<button type="button" class="fcard"><span class="fc-front">' + escapeHtml(cards[v].front || '') + '</span>' +
          '<span class="fc-back">' + escapeHtml(cards[v].back || '') + '</span></button>';
      }
      return c2 + '</div></div>';
    }
    if (m.kind === 'map') {
      return '<div class="ai-card"><div class="ai-head"><span class="ai-tag">خريطة ذهنية · ' + escapeHtml(m.range || '') + '</span>' +
        '<button type="button" class="btn btn-ghost small" data-mapdl="1">حمّل صورة</button></div><div class="map-wrap"></div></div>';
    }
    return '<div class="ai-card"><p>' + escapeHtml(d.text || '') + '</p></div>';
  }

  // ---------------------------------------------------------- quiz engine

  function renderQuizInto(wrap, m) {
    var host = wrap.querySelector('.quiz-host');
    if (!host) return;
    var st = m.qstate || (m.qstate = { i: 0, chosen: -1, right: 0, done: false });
    var qs = m.data.questions || [];
    var scoreEl = wrap.querySelector('[data-score]');
    if (scoreEl) scoreEl.textContent = st.done ? (st.right + ' / ' + qs.length) : (st.i + 1) + ' / ' + qs.length;
    if (!qs.length) { host.innerHTML = '<p class="muted">الكويز رجع فاضي. جرّب تاني.</p>'; return; }
    if (st.done) {
      host.innerHTML = '<div class="quiz-done"><strong>خلصت: ' + st.right + ' من ' + qs.length + '</strong>' +
        '<p class="muted small">' + (st.right === qs.length ? 'كل الإجابات صح.' : 'الأخطاء اتحفظت في نقاط الضعف.') + '</p>' +
        '<div class="row"><button type="button" class="btn btn-soft small" data-weak="1">راجع نقاط الضعف</button>' +
        '<button type="button" class="btn btn-ghost small" data-again="1">كويز تاني</button></div></div>';
      var wb = host.querySelector('[data-weak]');
      if (wb) wb.addEventListener('click', function () { openWeak(); });
      var ag = host.querySelector('[data-again]');
      if (ag) ag.addEventListener('click', function () { chatState.mode = 'quiz'; chatChips(); chatAsk('اعمل كويز على صفحة ' + (m.from || 1)); });
      return;
    }
    var q = qs[st.i];
    var opts = q.options || [];
    var html = '<div class="quiz-q"><p class="quiz-stem">' + escapeHtml(q.q || '') + '</p><div class="quiz-opts">';
    for (var i = 0; i < opts.length; i++) {
      var cls = 'quiz-opt';
      if (st.chosen >= 0) {
        if (i === q.answerIndex) cls += ' is-right';
        else if (i === st.chosen) cls += ' is-wrong';
      }
      html += '<button type="button" class="' + cls + '" data-opt="' + i + '">' + escapeHtml(opts[i]) + '</button>';
    }
    html += '</div>';
    if (st.chosen >= 0 && q.why) html += '<p class="quiz-why">' + escapeHtml(q.why) + '</p>';
    if (st.chosen >= 0) html += '<button type="button" class="btn btn-primary small" data-next="1">' + (st.i + 1 < qs.length ? 'اللي بعده' : 'شوف النتيجة') + '</button>';
    html += '</div>';
    host.innerHTML = html;
    var btns = host.querySelectorAll('[data-opt]');
    for (var b = 0; b < btns.length; b++) {
      btns[b].addEventListener('click', function (ev) {
        if (st.chosen >= 0) return;
        var idx = +ev.currentTarget.dataset.opt;
        st.chosen = idx;
        var ok = idx === q.answerIndex;
        if (ok) st.right++;
        weakAdd(state.doc, m.from || (state.section && state.section.page) || 1, m.range, q.q, ok);
        touchDay('quiz');
        saveChat(state.doc);
        renderQuizInto(wrap, m);
      });
    }
    var nx = host.querySelector('[data-next]');
    if (nx) nx.addEventListener('click', function () {
      st.chosen = -1;
      st.i++;
      if (st.i >= qs.length) { st.done = true; st.i = qs.length - 1; }
      saveChat(state.doc);
      renderQuizInto(wrap, m);
      if (st.done) { renderHome(); }
    });
  }

  // ---------------------------------------------------------- modes: prompts

  var CHAT_SYS = 'أنت مدرّس خصوصي بيشرح من كتاب الطالب نفسه. بترجع JSON بس، من غير أي كلام براه.';
  var MODE_SCHEMAS = {
    summary: {
      type: 'object',
      properties: { title: { type: 'string' }, points: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' } },
      required: ['title', 'points', 'summary']
    },
    quiz: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              q: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
              answerIndex: { type: 'integer' },
              why: { type: 'string' }
            },
            required: ['q', 'options', 'answerIndex', 'why']
          }
        }
      },
      required: ['questions']
    },
    essay: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: { q: { type: 'string' }, model_answer: { type: 'string' }, marks: { type: 'string' } },
            required: ['q', 'model_answer']
          }
        }
      },
      required: ['questions']
    },
    cards: {
      type: 'object',
      properties: {
        cards: {
          type: 'array',
          items: {
            type: 'object',
            properties: { front: { type: 'string' }, back: { type: 'string' } },
            required: ['front', 'back']
          }
        }
      },
      required: ['cards']
    },
    map: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        branches: {
          type: 'array',
          items: {
            type: 'object',
            properties: { label: { type: 'string' }, children: { type: 'array', items: { type: 'string' } } },
            required: ['label', 'children']
          }
        }
      },
      required: ['title', 'branches']
    }
  };

  function modePrompt(kind, text, label) {
    var head = 'النص من كتاب الطالب (' + label + '):\n"""\n' + text + '\n"""\n\n';
    if (kind === 'summary') return head + 'لخّص النص ده للطالب: title قصير، من 5 لـ8 نقاط أساسية كل نقطة جملة، وsummary من 3 لـ5 جمل بتمسك الفكرة الأساسية. استخدم كلام الكتاب نفسه في النقاط.';
    if (kind === 'quiz') return head + 'اعمل 6 أسئلة اختيار من متعدد من النص ده بس. كل سؤال له 4 اختيارات وإجابة صح واحدة (answerIndex من 0 لـ3) وجملة why تشرح ليه الإجابة صح. الأسئلة تقيس الفهم مش الحفظ الحرفي، وممنوع أي معلومة من برّه النص.';
    if (kind === 'essay') return head + 'اعمل من 4 لـ5 أسئلة مقالية من النص ده بس، وكل سؤال معاه إجابة نموذجية من النص نفسه، وmarks تقديري (مثلاً "٤ درجات").';
    if (kind === 'cards') return head + 'اعمل من 8 لـ12 فلاش كارد من النص ده. front سؤال أو مصطلح قصير، back الإجابة في سطر أو سطرين من الكتاب.';
    if (kind === 'map') return head + 'اعمل خريطة ذهنية للنص ده: title الموضوع، وbranches من 3 لـ6 فروع، كل فرع label قصير ومعاه children من 2 لـ4 نقاط قصيرة من النص.';
    return head;
  }

  function askMode(kind, text, label, opts) {
    if (kind === 'explain') return askModel(buildPrompt(text, settings.lang), CHAT_SYS, SCHEMA, 3000, opts);
    return askModel(modePrompt(kind, text, label), CHAT_SYS, MODE_SCHEMAS[kind], kind === 'quiz' ? 3000 : 2200, opts);
  }

  // ---------------------------------------------------------- chat flow

  function ensurePages(doc, secs) {
    var todo = [];
    for (var i = 0; i < secs.length; i++) if (secs[i].ocr && !docOcrDone(secs[i])) todo.push(secs[i]);
    if (!todo.length) return Promise.resolve(0);
    var chain = Promise.resolve();
    for (var j = 0; j < todo.length; j++) {
      (function (sec) {
        chain = chain.then(function () {
          return transcribePage(doc, sec.page).then(function (text) {
            if (text && !(sec.end > sec.start)) sectionFromOcrText(doc, sec, text);
            return text;
          });
        });
      })(todo[j]);
    }
    return chain.then(function () {
      renderLessons(doc.sections, currentFilter());
      return todo.length;
    });
  }

  function chatAsk(raw) {
    var doc = state.doc;
    if (!doc) { toast('ارفع ملف الأول.'); return; }
    var text = String(raw || '').trim();
    if (!text) return;
    var kind = chatState.mode || 'explain';
    // explicit mode words in the text win over the chip
    if (/^(لخّص|تلخيص)/.test(text)) kind = 'summary';
    else if (/كويز|اختبر|أسئلة اختيار/.test(text)) kind = 'quiz';
    else if (/مقالي/.test(text)) kind = 'essay';
    else if (/فلاش|كارد/.test(text)) kind = 'cards';
    else if (/خريطة|خرائط/.test(text)) kind = 'map';
    else if (/اشرح|فسّر|فسر|يعني إيه/.test(text)) kind = 'explain';

    var rng = parseRange(text, doc, state.section);
    var secs = sectionsInRange(doc, rng.from, rng.to);
    var label = rangeLabel(rng.from, rng.to);

    chatState.msgs.push({ role: 'user', text: text, at: Date.now() });
    var msg = { role: 'ai', kind: kind, label: 'بجهّز ' + modeById(kind).label + '…', loading: true, at: Date.now(), from: rng.from, to: rng.to, range: label };
    chatState.msgs.push(msg);
    if (!chatState.sid) { chatState.sid = 's' + Date.now(); chatState.at = Date.now(); }
    if (!chatState.at) chatState.at = Date.now();
    chatRender();
    saveChat(doc);
    $('#chat-input').value = '';

    var proceed = function () {
    if (!settings.key) {
      msg.loading = false;
      msg.error = 'محتاج مفتاح Gemini. افتح الإعدادات وحط المفتاح، وبعدها ارجع لي.';
      msg.errorTitle = 'محتاج مفتاح';
      chatRender();
      return;
    }
    var body = rangeText(doc, secs);
    if (!body.trim()) {
      msg.loading = false;
      if (doc.ocr) msg.error = 'الصفحات دي لسه متقريتش من صورها. افتح تاب النص واقراها الأول، وبعدها اسألني.';
      else msg.error = 'مفيش نص في الصفحات دي. جرّب نطاق صفحات تاني.';
      chatRender();
      return;
    }
    if (body.length > 14000) body = body.slice(0, 14000) + '\n…';
    markStudied(doc, secs[0]);
    touchDay('chat');
    var force = chatForce;
    chatForce = false;
    var onStatus = function (st) {
      if (!st) return;
      if (st.phase === 'retry') msg.label = 'جوجل مشغولة، بعيد المحاولة…';
      else if (st.index > 0) msg.label = 'بجرّب موديل تاني… (' + (st.index + 1) + ' من ' + st.count + ')';
      else msg.label = 'بجهّز ' + modeById(kind).label + '…';
      msg.loading = true;
      chatRender();
    };
    askMode(kind, body, label, { onStatus: onStatus, force: force }).then(function (rawJson) {
      var data = parseJson(rawJson);
      msg.loading = false;
      msg.data = data;
      if (kind === 'quiz') msg.qstate = { i: 0, chosen: -1, right: 0, done: false };
      chatRender();
      saveChat(doc);
      renderHome();
    }).catch(function (err) {
      msg.loading = false;
      var st = err && err.status;
      var full = (err && err.message) || String(err);
      var cut = full.indexOf(' [');
      msg.error = cut > 0 ? full.slice(0, cut) : full;
      msg.errorRaw = cut > 0 ? full.slice(cut + 1) : '';
      msg.errorTitle = 'مش قادر أكمل';
      chatRender();
      saveChat(doc);
      if (st === 400 || st === 404) {
        ensureModel().then(function (changed) {
          if (!changed) return false;
          delete msg.error;
          msg.loading = true;
          chatRender();
          return askMode(kind, body, label, { onStatus: onStatus }).then(function (rawJson) {
            var data = parseJson(rawJson);
            msg.loading = false;
            msg.data = data;
            if (kind === 'quiz') msg.qstate = { i: 0, chosen: -1, right: 0, done: false };
            chatRender();
            saveChat(doc);
            return true;
          }).catch(function (e2) {
            msg.loading = false;
            var f2 = (e2 && e2.message) || String(e2);
            var c2 = f2.indexOf(' [');
            msg.error = c2 > 0 ? f2.slice(0, c2) : f2;
            msg.errorRaw = c2 > 0 ? f2.slice(c2 + 1) : '';
            msg.errorTitle = 'مش قادر أكمل';
            chatRender();
          });
        });
      }
    });
    };

    if (doc.ocr) {
      var need = [];
      for (var ni = 0; ni < secs.length; ni++) if (secs[ni].ocr && !docOcrDone(secs[ni])) need.push(secs[ni]);
      if (need.length) {
        msg.label = need.length > 1 ? "بقرا الصفحات من الصور…" : "بقرا الصفحة من الصورة…";
        chatRender();
        ensurePages(doc, secs).then(function () { proceed(); }).catch(function (e) {
          msg.loading = false;
          msg.error = (e && e.message) || String(e);
          chatRender();
          saveChat(doc);
        });
        return;
      }
    }
    proceed();
  }

  function cardPlain(host) {
    var parts = [];
    var t = host.querySelector('.ai-title');
    if (t) parts.push(t.textContent.trim());
    var pts = host.querySelectorAll('.ai-points li');
    for (var i = 0; i < pts.length; i++) parts.push(pts[i].textContent.trim());
    var ps = host.querySelectorAll('.ai-text p');
    for (var j = 0; j < ps.length; j++) parts.push(ps[j].textContent.trim());
    var eg = host.querySelector('.ai-eg');
    if (eg) parts.push(eg.textContent.trim());
    var terms = host.querySelectorAll('.ai-term');
    for (var k = 0; k < terms.length; k++) parts.push(terms[k].textContent.trim());
    return parts.join('\n');
  }

  function chatActions(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('[data-read],[data-mapdl],[data-retry]') : null;
    if (!btn) return;
    var host = btn.closest('.chat-msg');
    var idx = host ? Number(host.dataset.idx) : -1;
    if (btn.hasAttribute('data-read')) {
      var plain = cardPlain(host);
      if (!plain) { toast('مفيش نص يتقرا هنا.'); return; }
      var chunks = chunkText(plain, 220).map(function (t) { return { text: t, sentences: [] }; });
      ttsStart(chunks, 'chat', 0);
      return;
    }
    if (btn.hasAttribute('data-mapdl')) {
      var svg = host.querySelector('svg');
      if (svg) downloadSvg(svg, 'mindmap.png');
      return;
    }
    if (btn.hasAttribute('data-retry') && idx >= 0) {
      var text = '';
      for (var i = idx - 1; i >= 0; i--) {
        if (chatState.msgs[i] && chatState.msgs[i].role === 'user') { text = chatState.msgs[i].text; chatState.msgs.splice(i, 2); break; }
      }
      chatRender();
      chatForce = true;
      if (text) chatAsk(text);
    }
  }

  function chatOpenSession(rec) {
    chatState.sid = rec.id;
    chatState.at = rec.at;
    chatState.msgs = rec.msgs || [];
    chatRender();
    setPane('chat');
  }

  function chatNew() {
    chatState = { msgs: [], mode: chatState.mode, sid: '', at: 0 };
    chatRender();
    setPane('chat');
  }

  function openChat() {
    setPane('chat');
    chatRender();
  }

  // ---------------------------------------------------------- home + weak points

  function renderHome() {
    var host = $('#home-body');
    if (!host) return;
    var doc = state.doc;
    var st = streakDays();
    var pct = progressPct(doc);
    var weak = weakList(doc);
    var sessions = doc ? sessionsOf(doc).length : 0;
    var html = '<div class="home-cards">' +
      '<div class="hcard"><span class="hnum">' + st + '</span><span class="hlab">يوم متواصل</span></div>' +
      '<div class="hcard"><span class="hnum">' + pct + '%</span><span class="hlab">خلصت من الكتاب</span></div>' +
      '<div class="hcard"><span class="hnum">' + weak.length + '</span><span class="hlab">نقطة محتاجة مراجعة</span></div>' +
      '<div class="hcard"><span class="hnum">' + sessions + '</span><span class="hlab">جلسة مذاكرة</span></div>' +
      '</div>';
    if (doc) {
      html += '<div class="home-book"><div><strong>' + escapeHtml(doc.name || 'الكتاب') + '</strong>' +
        '<span class="muted small">' + (doc.pageCount || doc.sections.length) + ' صفحة · ' + studiedCount(doc) + ' صفحة اتذاكرت</span></div>' +
        '<button type="button" class="btn btn-primary small" data-go="chat">كمّل مذاكرة</button></div>';
    }
    html += '<div class="home-actions">' +
      '<button type="button" class="btn btn-soft" data-go="explain">اشرح الصفحة اللي وقفت عندها</button>' +
      '<button type="button" class="btn btn-soft" data-go="quiz">كويز سريع</button>' +
      '<button type="button" class="btn btn-soft" data-go="weak">راجع نقاط الضعف</button>' +
      '<button type="button" class="btn btn-ghost" data-go="sessions">جلساتي</button>' +
      '</div>';
    if (weak.length) {
      html += '<div class="home-weak"><h3>نقاط الضعف</h3>';
      for (var i = 0; i < weak.length && i < 5; i++) {
        html += '<div class="weak-row"><span>' + escapeHtml(weak[i].label) + '</span>' +
          '<span class="weak-bad">' + weak[i].wrong + ' غلط</span>' +
          '<button type="button" class="btn btn-ghost small" data-weakpage="' + weak[i].page + '">راجعها</button></div>';
      }
      html += '</div>';
    }
    host.innerHTML = html;
    var gos = host.querySelectorAll('[data-go]');
    for (var g = 0; g < gos.length; g++) {
      gos[g].addEventListener('click', function (ev) {
        var k = ev.currentTarget.dataset.go;
        if (k === 'weak') { openWeak(); return; }
        if (k === 'sessions') { openSessions(); return; }
        chatState.mode = k === 'quiz' ? 'quiz' : 'explain';
        openChat();
        chatChips();
        var sec = state.section;
        var page = sec && sec.page ? sec.page : 1;
        chatAsk((k === 'quiz' ? 'اعمل كويز على صفحة ' : 'اشرح صفحة ') + page);
      });
    }
    var wps = host.querySelectorAll('[data-weakpage]');
    for (var w = 0; w < wps.length; w++) {
      wps[w].addEventListener('click', function (ev) {
        var page = ev.currentTarget.dataset.weakpage;
        var sec = findPageSection(+page);
        if (sec) openSection(sec);
        chatState.mode = 'quiz';
        openChat();
        chatChips();
        chatAsk('اعمل كويز على صفحة ' + page);
      });
    }
  }

  function openWeak() {
    setPane('weak');
    renderWeak();
  }

  function renderWeak() {
    var host = $('#weak-body');
    if (!host) return;
    var weak = weakList(state.doc);
    if (!weak.length) {
      host.innerHTML = '<div class="empty-card"><strong>مفيش نقاط ضعف لسه</strong>اعمل كويز الأول، وأنا هجمع اللي بتغلط فيه هنا.</div>';
      return;
    }
    var html = '<p class="muted small">مرتبة بالأكثر غلط. دوس «راجعها» وهعملك كويز على الصفحة دي بس.</p>';
    for (var i = 0; i < weak.length; i++) {
      html += '<div class="weak-card"><div class="weak-head"><strong>' + escapeHtml(weak[i].label) + '</strong>' +
        '<span class="weak-bad">' + weak[i].wrong + ' غلط · ' + weak[i].right + ' صح</span></div>';
      if (weak[i].samples && weak[i].samples.length) {
        html += '<ul class="weak-samples">';
        for (var s = 0; s < weak[i].samples.length && s < 3; s++) html += '<li>' + escapeHtml(weak[i].samples[s]) + '</li>';
        html += '</ul>';
      }
      html += '<button type="button" class="btn btn-soft small" data-rev="' + weak[i].page + '">راجعها</button></div>';
    }
    host.innerHTML = html;
    var rv = host.querySelectorAll('[data-rev]');
    for (var r = 0; r < rv.length; r++) {
      rv[r].addEventListener('click', function (ev) {
        var page = ev.currentTarget.dataset.rev;
        var sec = findPageSection(+page);
        if (sec) openSection(sec);
        chatState.mode = 'quiz';
        openChat();
        chatChips();
        chatAsk('اعمل كويز على صفحة ' + page);
      });
    }
  }

  function openSessions() {
    setPane('sessions');
    renderSessions();
  }

  function renderSessions() {
    var host = $('#sessions-body');
    if (!host) return;
    var list = state.doc ? sessionsOf(state.doc) : [];
    if (!list.length) {
      host.innerHTML = '<div class="empty-card"><strong>مفيش جلسات</strong>أول ما تسأل في المحادثة، الجلسة بتتحفظ هنا لوحدها.</div>';
      return;
    }
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var rec = list[i];
      var first = '';
      for (var j = 0; j < rec.msgs.length; j++) if (rec.msgs[j].role === 'user') { first = rec.msgs[j].text; break; }
      var when = new Date(rec.at || Date.now());
      html += '<button type="button" class="sess-row" data-sid="' + escapeHtml(rec.id) + '">' +
        '<span class="sess-title">' + escapeHtml(first || 'جلسة') + '</span>' +
        '<span class="muted small">' + when.toLocaleDateString('ar-EG') + ' · ' + rec.msgs.length + ' رسالة</span></button>';
    }
    host.innerHTML = html;
    var rows = host.querySelectorAll('[data-sid]');
    for (var r = 0; r < rows.length; r++) {
      rows[r].addEventListener('click', function (ev) {
        var id = ev.currentTarget.dataset.sid;
        var list2 = sessionsOf(state.doc);
        for (var k = 0; k < list2.length; k++) if (list2[k].id === id) { chatOpenSession(list2[k]); return; }
      });
    }
  }

  function initStudy() {
    var form = $('#chat-form');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        chatAsk($('#chat-input').value);
      });
    }
    var input = $('#chat-input');
    if (input) {
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); chatAsk(input.value); }
      });
    }
    var logEl = $('#chat-log');
    if (logEl) logEl.addEventListener('click', chatActions);
    var nb = $('#btn-chat-new');
    if (nb) nb.addEventListener('click', chatNew);
    var sb = $('#btn-chat-sessions');
    if (sb) sb.addEventListener('click', openSessions);
    var hb = $('#btn-home');
    if (hb) hb.addEventListener('click', function () { setPane('home'); renderHome(); });
    chatChips();
    chatRender();
    renderHome();
  }

  function setPaneIfMobile(name) {
    if (window.innerWidth < 900) setPane(name);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
