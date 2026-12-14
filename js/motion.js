/* ============================================================================
   مَدّ — محرك الحركة
   سكرول ناعم، ظهور متدرج، بارالاكس، أقسام مثبتة، لوك بوك بالعرض، كيرسور،
   أزرار مغناطيسية، وانتقال بين الصفحات. مش محتاج تعدل هنا.
   ========================================================================== */
(function () {
  "use strict";

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia("(hover:hover) and (pointer:fine)").matches;
  var M = window.Motion = { reduce: reduce };

  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ------------------------------------------------------ ١. السكرول الناعم */
  function smoothScroll() {
    if (reduce || !fine) return;
    var target = window.scrollY, current = target, raf = null;
    var maxY = function () { return document.documentElement.scrollHeight - window.innerHeight; };

    function loop() {
      current += (target - current) * 0.11;
      if (Math.abs(target - current) < 0.5) current = target;
      window.scrollTo(0, current);
      raf = current !== target ? requestAnimationFrame(loop) : null;
    }
    function go(delta) {
      target = clamp(target + delta, 0, maxY());
      if (!raf) raf = requestAnimationFrame(loop);
    }
    window.addEventListener("wheel", function (e) {
      if (e.ctrlKey) return;
      e.preventDefault();
      var d = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
      go(d);
    }, { passive: false });

    /* لو المستخدم سحب الاسكرول بار أو استخدم الكيبورد، نرجع نتزامن */
    window.addEventListener("scroll", function () {
      if (Math.abs(window.scrollY - current) > 3) { target = current = window.scrollY; }
    }, { passive: true });

    M.scrollTo = function (y) { target = clamp(y, 0, maxY()); if (!raf) raf = requestAnimationFrame(loop); };
  }

  /* --------------------------------------------------- ٢. الظهور بالتمرير */
  var io = null;
  function observe(root) {
    if (!("IntersectionObserver" in window)) {
      $$("[data-reveal],[data-clip],.ln", root).forEach(function (el) { el.classList.add("is-in"); });
      return;
    }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); }
        });
      }, { rootMargin: "0px 0px -12% 0px", threshold: 0.08 });
    }
    $$("[data-reveal],[data-clip],.reveal", root).forEach(function (el) {
      /* اللي ظاهر أصلاً في الشاشة يظهر فوراً من غير ما نستنى تمرير */
      var r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.92 && r.bottom > 0) { el.classList.add("is-in"); return; }
      io.observe(el);
    });
  }

  /* -------------------------------------------- ٣. حلقة التمرير الرئيسية */
  var parallax = [], pins = [], looks = [];
  function frame() {
    var y = window.scrollY, vh = window.innerHeight;

    /* الهيدر */
    var hdr = $(".hdr");
    if (hdr) hdr.classList.toggle("is-solid", y > 40);

    /* بارالاكس */
    for (var i = 0; i < parallax.length; i++) {
      var p = parallax[i], r = p.el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) continue;
      var mid = r.top + r.height / 2 - vh / 2;
      var off = clamp(-mid * p.speed, -r.height * 0.09, r.height * 0.09);
      p.el.style.transform = "translate3d(0," + off.toFixed(2) + "px,0)" + (p.zoom ? " scale(1.14)" : "");
    }

    /* الأقسام المثبتة */
    for (var j = 0; j < pins.length; j++) {
      var pin = pins[j], box = pin.el.getBoundingClientRect();
      var total = pin.el.offsetHeight - vh;
      if (total <= 0) continue;
      var prog = clamp(-box.top / total, 0, 1);
      var idx = Math.min(pin.items.length - 1, Math.floor(prog * pin.items.length));
      if (idx !== pin.active) {
        pin.active = idx;
        pin.items.forEach(function (it, k) { it.classList.toggle("is-on", k === idx); });
        pin.media.forEach(function (it, k) { it.classList.toggle("is-on", k === idx); });
      }
      if (pin.bar) pin.bar.style.setProperty("--p", prog.toFixed(3));
      if (pin.num) pin.num.textContent = ("0" + (idx + 1)).slice(-2);
    }

    /* اللوك بوك الأفقي */
    for (var k = 0; k < looks.length; k++) {
      var L = looks[k];
      if (!L.on) continue;
      var b = L.el.getBoundingClientRect();
      var t = L.el.offsetHeight - vh;
      if (t <= 0) continue;
      var pr = clamp(-b.top / t, 0, 1);
      L.track.style.transform = "translate3d(" + (-pr * L.dist).toFixed(2) + "px,0,0)";
    }
  }
  function startLoop() {
    var queued = false;
    function onScroll() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; frame(); });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", function () { onScroll(); }, { passive: true });
    frame();
  }

  /* -------------------------------------------------- ٤. تجهيز الأقسام */
  M.registerParallax = function (root) {
    $$("[data-parallax]", root).forEach(function (el) {
      if (el.__px) return;
      el.__px = true;
      parallax.push({ el: el, speed: parseFloat(el.getAttribute("data-parallax")) || 0.1, zoom: el.hasAttribute("data-zoom") });
    });
  };

  M.registerPins = function (root) {
    $$("[data-pin]", root).forEach(function (el) {
      if (el.__pin) return;
      el.__pin = true;
      var media = $$(".pin__media img", el);
      var items = $$(".ch", el);
      if (!media.length) return;
      pins.push({ el: el, media: media, items: items, bar: $(".pin__bar", el), num: document.getElementById("pinN"), active: -1 });
    });
  };

  M.registerLooks = function (root) {
    looks = [];
    $$("[data-look]", root).forEach(function (el) {
      var track = $(".look__track", el);
      if (!track) return;
      var obj = { el: el, track: track, dist: 0, on: false };
      looks.push(obj);
      var measure = function () {
        var wide = window.innerWidth > 860 && !reduce;
        obj.on = wide;
        if (wide) {
          var last = track.lastElementChild;
          var pad = parseFloat(window.getComputedStyle(track).paddingInlineEnd) || 0;
          var contentW = last ? (last.offsetLeft + last.offsetWidth + pad) : track.scrollWidth;
          obj.dist = Math.max(0, contentW - window.innerWidth);
          el.style.height = (obj.dist + window.innerHeight) + "px";
        } else {
          el.style.height = "";
          track.style.transform = "";
        }
      };
      measure();
      window.addEventListener("resize", measure, { passive: true });
    });
  };

  /* ------------------------------------------------------ ٥. الكيرسور */
  function cursor() {
    if (!fine || reduce) return;
    var dot = $(".cur__dot"), ring = $(".cur__ring");
    if (!dot || !ring) return;
    document.documentElement.classList.add("has-cursor");
    var mx = window.innerWidth / 2, my = window.innerHeight / 2, rx = mx, ry = my;
    window.addEventListener("mousemove", function (e) {
      mx = e.clientX; my = e.clientY;
      dot.style.transform = "translate3d(" + mx + "px," + my + "px,0)";
    }, { passive: true });
    (function loop() {
      rx += (mx - rx) * 0.16; ry += (my - ry) * 0.16;
      ring.style.transform = "translate3d(" + rx.toFixed(2) + "px," + ry.toFixed(2) + "px,0)";
      requestAnimationFrame(loop);
    })();

    document.addEventListener("mouseover", function (e) {
      var t = e.target.closest("a,button,[data-cursor],input,textarea,select,summary");
      var hot = e.target.closest("[data-cursor]");
      ring.classList.toggle("is-hot", !!hot);
      ring.classList.toggle("is-link", !!t && !hot);
      ring.setAttribute("data-label", hot ? hot.getAttribute("data-cursor") : "");
    });
    document.addEventListener("mouseleave", function () { ring.style.opacity = "0"; dot.style.opacity = "0"; });
    document.addEventListener("mouseenter", function () { ring.style.opacity = ""; dot.style.opacity = ""; });
  }

  /* ------------------------------------------------- ٦. الأزرار المغناطيسية */
  M.magnetic = function (root) {
    if (!fine || reduce) return;
    $$("[data-magnetic]", root).forEach(function (el) {
      if (el.__mag) return;
      el.__mag = true;
      el.addEventListener("mousemove", function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - r.left - r.width / 2) * 0.26;
        var y = (e.clientY - r.top - r.height / 2) * 0.42;
        el.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
      });
      el.addEventListener("mouseleave", function () { el.style.transform = ""; });
    });
  };

  /* ------------------------------------------- ٧. الظهور الأول + الانتقال */
  function transitions() {
    var c = $("#curtain");
    if (!c) return;

    var navTimer = null, safetyTimer = null;

    function samePage(a, b) {
      var norm = function (p) {
        p = String(p || "/").replace(/\/index\.html?$/i, "/");
        return p === "" ? "/" : p;
      };
      return norm(a) === norm(b);
    }

    /* حالة نظيفة مضمونة: الستارة مفتوحة، مفيش بلوك، مفيش مؤقتات شغالة */
    function open() {
      if (navTimer) { clearTimeout(navTimer); navTimer = null; }
      if (safetyTimer) { clearTimeout(safetyTimer); safetyTimer = null; }
      c.classList.remove("is-busy");
      c.classList.add("is-open");
    }
    function shut() {
      c.classList.remove("is-open");
      c.classList.add("is-busy");
    }

    if (reduce) { open(); return; }

    /* الستارة تتفتح على أي مسار تحميل ممكن */
    requestAnimationFrame(function () { setTimeout(open, 140); });
    window.addEventListener("load", open);
    window.addEventListener("pageshow", open);          /* بيشمل الرجوع من الكاش (bfcache) */
    document.addEventListener("visibilitychange", function () { if (!document.hidden) open(); });
    setTimeout(open, 2600);                              /* شبكة أمان لو أي حاجة علقت */

    document.addEventListener("click", function (e) {
      if (e.button !== 0) return;
      var a = e.target.closest("a[href]");
      if (!a) return;
      var href = a.getAttribute("href");
      if (!href || a.target === "_blank" || a.hasAttribute("download")) return;
      if (/^(https?:|mailto:|tel:|javascript:)/i.test(href)) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      var url;
      try { url = new URL(href, location.href); } catch (err) { return; }

      /* نفس الصفحة (لينك جوه الصفحة): مفيش تحميل جديد، فمفيش ستارة خالص.
         لازم نعتبر "/" و "/index.html" نفس الصفحة، لأن الدومين بيفتح على "/"
         واللينكات مكتوبة "index.html#..." */
      if (samePage(url.pathname, location.pathname) && url.search === location.search) {
        if (!url.hash) return;
        var target = null;
        try { target = document.querySelector(url.hash); } catch (err) { target = null; }
        e.preventDefault();
        open();
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
        if (history.replaceState) history.replaceState(null, "", url.hash);
        return;
      }

      /* صفحة تانية: قفل الستارة، وبعدها نروح — مع إلغاء أي انتقال سابق */
      e.preventDefault();
      if (navTimer) { clearTimeout(navTimer); navTimer = null; }
      shut();
      navTimer = setTimeout(function () { window.location.href = url.href; }, 620);
      /* لو الملاحة ما حصلتش لأي سبب، الستارة ترجع تتفتح لوحدها */
      safetyTimer = setTimeout(open, 2400);
    });
  }

  /* ------------------------------------------------------------ التشغيل */
  M.init = function () {
    smoothScroll();
    observe(document);
    M.registerParallax(document);
    M.registerPins(document);
    /* اللوك بوك بقى سحب أفقي طبيعي */
    M.magnetic(document);
    cursor();
    transitions();
    startLoop();
  };

  /* عناصر جديدة بتتضاف بعد الرندر */
  M.refresh = function (root) {
    observe(root);
    M.registerParallax(root);
    M.registerPins(root);
    M.registerLooks(root);
    M.magnetic(root);
  };
})();
