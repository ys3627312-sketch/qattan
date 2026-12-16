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
    voiceEngine: 'gemini', ttsVoice: 'Kore', ttsModel: 'gemini-3.8-flash-tts', ttsAccent: 'auto' };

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

  function extractPdf(file, onProgress) {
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
      for (var p = 1; p <= pdf.numPages; p++) _loop(p);
      return chain.then(function () { return { pages: pages, pageCount: pdf.numPages }; });
    });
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
        var title = doc.text.slice(s, lines[marks[m]].end).trim();
        sections.push(makeSection(doc, s, e, title || ('درس ' + (m + 1))));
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

  // ================================================================== STATE

  var state = { doc: null, section: null, explain: {}, sentences: [], chunks: [], explainList: [], explainChunks: [] };

  function openDoc(doc, keepSectionId) {
    state.doc = doc;
    state.explain = {};
    $('#screen-upload').classList.add('hidden');
    $('#screen-work').classList.remove('hidden');
    $('#doc-name').textContent = doc.name || 'مادة';
    var meta = [];
    if (doc.pageCount) meta.push(doc.pageCount + ' صفحة');
    meta.push(doc.sections.length + ' درس');
    meta.push(words(doc.text).toLocaleString('ar-EG') + ' كلمة');
    $('#doc-meta').textContent = meta.join(' · ');
    renderLessons(doc.sections);
    var sec = null;
    if (keepSectionId) {
      for (var i = 0; i < doc.sections.length; i++) if (doc.sections[i].id === keepSectionId) sec = doc.sections[i];
    }
    openSection(sec || doc.sections[0]);
    if (window.innerWidth < 900 && !keepSectionId) setPane('lessons');
    saveDoc(doc);
  }

  function saveDoc(doc) {
    try {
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
      if (!s || typeof s.text !== 'string' || !s.text.length) return null;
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
        body.appendChild(h);
        continue;
      }
      var el = document.createElement('p');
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
      body.appendChild(el);
    }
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
      terms: {
        type: 'array',
        items: {
          type: 'object',
          properties: { term: { type: 'string' }, definition: { type: 'string' } },
          required: ['term', 'definition']
        }
      }
    },
    required: ['title', 'key_points', 'explanation', 'terms']
  };

  function buildPrompt(text, lang) {
    var langLine = lang === 'ar'
      ? 'اكتب كل الشرح بالعربي الفصيح المبسّط، حتى لو النص إنجليزي.'
      : 'اكتب الشرح بنفس لغة النص المرفق.';
    return 'هذا نص درس من مادة دراسية. اشرحه لطالب يذاكر لوحده.\n' +
      langLine + '\n' +
      'الشروط:\n' +
      '- جمل قصيرة وواضحة، لأن الشرح هيتقرا بصوت عالي. ممنوع أي ماركداون أو رموز أو نقاط داخل حقل الشرح.\n' +
      '- title: عنوان قصير للدرس (٦ كلمات كحد أقصى).\n' +
      '- key_points: من ٤ لـ٦ نقاط أساسية، كل نقطة جملة واحدة قصيرة.\n' +
      '- explanation: من ٣ لـ٦ فقرات قصيرة تشرح الفكرة بأسلوب بسيط مع مثال لو ينفع.\n' +
      '- terms: المصطلحات المهمة اللي في النص (٠ لـ٦)، كل مصطلح مع تعريف قصير. لو مفيش، ارجع مصفوفة فاضية.\n' +
      '- متضيفش معلومات من برّه النص إلا لو لازمة للفهم، وخلّيها في حدود.\n\n' +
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

  function apiError(status, data) {
    var msg = (data && (data.error && (data.error.message || data.error.status))) || '';
    if (status === 400) return 'المفتاح أو الطلب مرفوض. اتأكد إن المفتاح مكتوب صح وإن الـ Generative Language API مفعّل في المشروع. ' + msg;
    if (status === 401 || status === 403) return 'المفتاح مش مسموح له يستخدم الموديل ده. جرّب مفتاح تاني من AI Studio أو غيّر الموديل من الإعدادات. ' + msg;
    if (status === 404) return 'الموديل مش موجود للمفتاح ده. غيّر الموديل من الإعدادات. ' + msg;
    if (status === 429) return 'الحد المجاني خلص دلوقتي. استنى شوية وجرّب تاني، أو غيّر الموديل من الإعدادات. ' + msg;
    if (status >= 500) return 'جوجل عندها مشكلة دلوقتي. جرّب بعد دقيقة. ' + msg;
    return 'حصل خطأ (' + status + '). ' + msg;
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

  function postJson(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.key },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(apiError(res.status, data));
          err.status = res.status;
          err.retryLegacy = (res.status === 400 || res.status === 404);
          if (res.status === 429) err.quota = parseQuotaError(data);
          throw err;
        }
        return { data: data };
      });
    });
  }

  function callApi(prompt, system) {
    var model = settings.model || 'gemini-4-hydrogen';
    bumpQuota('text');
    return postJson(API_URL, {
      model: model,
      input: prompt,
      system_instruction: system,
      generation_config: { max_output_tokens: 2600, thinking_level: 'low' },
      response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA },
      store: false
    }).catch(function (err) {
      if (!err || !err.retryLegacy) throw err;
      // older projects still answer on the classic endpoint
      return postJson('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: system }] },
        generationConfig: { maxOutputTokens: 2600, responseMimeType: 'application/json', responseSchema: legacySchema(SCHEMA) }
      });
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
      state.explain[sec.id] = { text: text, error: err.message || String(err) };
      renderExplain(sec);
    });
  }

  function renderExplain(sec) {
    var box = $('#explain-body');
    var copy = $('#btn-copy');
    box.innerHTML = '';
    copy.classList.add('hidden');
    state.explainList = [];
    state.explainChunks = [];
    if (!sec) { box.innerHTML = '<p class="empty">اختار درس الأول.</p>'; return; }

    var entry = state.explain[sec.id];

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
    for (var i = 0; i < panes.length; i++) {
      panes[i].classList.toggle('hidden', window.innerWidth < 900 && panes[i].dataset.pane !== name);
    }
    var tabs = document.querySelectorAll('.tab');
    for (var j = 0; j < tabs.length; j++) tabs[j].classList.toggle('is-active', tabs[j].dataset.pane === name);
  }

  function fillVoiceControls() {
    var sel = $('#tts-voice');
    sel.innerHTML = '';
    for (var i = 0; i < GEMINI_VOICES.length; i++) {
      var o = document.createElement('option');
      o.value = GEMINI_VOICES[i][0];
      o.textContent = GEMINI_VOICES[i][1];
      sel.appendChild(o);
    }
    sel.value = settings.ttsVoice || 'Kore';
    $('#tts-model').value = settings.ttsModel || 'gemini-3.8-flash-tts';
    $('#tts-accent').value = settings.ttsAccent || 'auto';
    var eng = settings.voiceEngine === 'device' ? 'device' : 'gemini';
    document.getElementById(eng === 'gemini' ? 'eng-gemini' : 'eng-device').checked = true;
    updateEngineNote();
    quota.resetLabel = nextResetLabel();
    renderQuotaNote();
    idbCount().then(function (n) {
      $('#audio-cache-note').textContent = n ? (n + ' جملة صوت محفوظة على الجهاز، مش هتتكلف طلبات تاني.') : 'مفيش أصوات محفوظة لسه.';
    });
  }

  function updateEngineNote() {
    var eng = document.querySelector('input[name="engine"]:checked');
    var isGem = !eng || eng.value === 'gemini';
    $('#engine-note').textContent = isGem
      ? 'صوت Gemini: جودة عالية، شغال بمفتاحك، ومجاني في الطبقة المجانية. أول مرة بس بيسأل، بعد كده بيتحفظ على جهازك.'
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
    extractPdf(file, showProgress).then(function (r) {
      var doc = buildDoc(file.name.replace(/\.pdf$/i, ''), r.pages, r.pageCount);
      hideProgress();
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

    // saved doc
    var saved = loadSavedDoc();
    if (saved && saved.doc) {
      $('#resume').classList.remove('hidden');
      $('#resume-name').textContent = saved.doc.name || 'مادة';
      var when = new Date(Number(localStorage.getItem(LS_DOC) ? JSON.parse(localStorage.getItem(LS_DOC)).savedAt : Date.now()));
      $('#resume-meta').textContent = saved.doc.sections.length + ' درس · ' + (saved.doc.pageCount ? saved.doc.pageCount + ' صفحة · ' : '') +
        'آخر مرة ' + when.toLocaleDateString('ar-EG');
      $('#btn-resume').addEventListener('click', function () { openDoc(saved.doc, saved.sectionId); });
    }

    // work screen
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

  function setPaneIfMobile(name) {
    if (window.innerWidth < 900) setPane(name);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
