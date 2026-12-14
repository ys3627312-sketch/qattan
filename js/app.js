/* ============================================================================
   مَدّ — تشغيل المتجر
   بيبني الهيدر والفوتر والسلة من config.js، ويرسم الصفحات، وبيتعامل مع الواتساب.
   مش محتاج تعدل هنا. كل حاجة بتتظبط من config.js
   ========================================================================== */
(function () {
  "use strict";

  var C = window.MADD;
  if (!C) { console.error("config.js مش موجود"); return; }

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  var page = document.body.getAttribute("data-page");

  /* يصغّر العنوان لحد ما أطول سطر يدخل في عرض العمود (عشان يشتغل مع أي كلام) */
  function fitLines(host, min) {
    if (!host) return;
    var lines = $$(".ln > i", host);
    if (!lines.length) return;
    host.style.fontSize = "";
    var size = parseFloat(window.getComputedStyle(host).fontSize);
    var w = host.clientWidth - 2;
    var widths = function () { return lines.map(function (i) { return i.getBoundingClientRect().width; }); };
    var maxW = Math.max.apply(null, widths());
    /* نكبّر لحد ما أطول سطر يملأ العمود */
    if (maxW > 0 && w > 0) {
      size = Math.max(size * 0.4, Math.min(size * 2.4, size * (w / maxW) * 0.985));
      host.style.fontSize = size.toFixed(1) + "px";
    }
    /* وبعدين نصغّر لو لسه فيه سطر خارج */
    for (var k = 0; k < 40; k++) {
      if (Math.max.apply(null, widths()) <= w) break;
      size *= 0.965;
      if (size < (min || 26)) break;
      host.style.fontSize = size.toFixed(1) + "px";
    }
    /* وميطلعش بره الشاشة (الهيرو لازم يقعد في شاشة واحدة) */
    var hero = host.closest(".hero");
    if (hero && window.innerWidth > 860) {
      for (var j = 0; j < 40; j++) {
        if (hero.scrollHeight <= window.innerHeight + 1) break;
        size *= 0.96;
        if (size < (min || 26)) break;
        host.style.fontSize = size.toFixed(1) + "px";
      }
    }
  }
  window.addEventListener("resize", function () {
    var h = $("#heroTitle"); if (h) fitLines(h, 30);
  }, { passive: true });

  /* ------------------------------------------------------------- الأدوات */
  function money(n) {
    var v = Math.round(Number(n) || 0).toLocaleString("en-US");
    return C.currency.position === "before" ? C.currency.label + " " + v : v + " " + C.currency.label;
  }
  function product(id) {
    for (var i = 0; i < C.products.length; i++) if (C.products[i].id === id) return C.products[i];
    return null;
  }
  function catLabel(id) {
    for (var i = 0; i < C.categories.length; i++) if (C.categories[i].id === id) return C.categories[i].label;
    return "";
  }
  function waLink(text) {
    return "https://wa.me/" + String(C.whatsapp).replace(/\D/g, "") + (text ? "?text=" + encodeURIComponent(text) : "");
  }

  /* -------------------------------------------------------------- السلة */
  var KEY = "madd_cart_v1";
  var cart = [];
  try { cart = JSON.parse(localStorage.getItem(KEY) || "[]") || []; } catch (e) { cart = []; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {} }
  function cartCount() { return cart.reduce(function (s, i) { return s + i.qty; }, 0); }
  function subtotal() {
    return cart.reduce(function (s, i) {
      var p = product(i.id); return s + (p ? p.price * i.qty : 0);
    }, 0);
  }
  function shippingCost() {
    var s = subtotal();
    if (!cart.length) return 0;
    if (C.shipping.freeOver && s >= C.shipping.freeOver) return 0;
    return C.shipping.flat;
  }
  function addToCart(id, size, color, qty) {
    var p = product(id); if (!p) return;
    var key = id + "|" + (size || "") + "|" + (color || "");
    var found = null;
    for (var i = 0; i < cart.length; i++) if (cart[i].key === key) found = cart[i];
    if (found) found.qty += qty || 1;
    else cart.push({ key: key, id: id, size: size || "", color: color || "", qty: qty || 1 });
    save(); renderCart(); openDrawer();
  }
  function setQty(key, d) {
    for (var i = 0; i < cart.length; i++) {
      if (cart[i].key === key) {
        cart[i].qty += d;
        if (cart[i].qty < 1) cart.splice(i, 1);
        break;
      }
    }
    save(); renderCart();
  }
  function removeLine(key) {
    cart = cart.filter(function (i) { return i.key !== key; });
    save(); renderCart();
  }

  /* ------------------------------------------------------ الهيكل الثابت */
  function shell() {
    var css = function (u) { return u; };
    var head =
      '<div class="curtain" id="curtain">' +
        '<div class="curtain__p curtain__p--t"></div>' +
        '<div class="curtain__p curtain__p--b"></div>' +
        '<div class="curtain__mark">' + esc(C.store.name) + '</div>' +
      '</div>' +
      '<div class="grain" aria-hidden="true"></div>' +
      '<div class="cur" aria-hidden="true"><div class="cur__dot"></div><div class="cur__ring"></div></div>' +
      '<header class="hdr" id="hdr">' +
        '<a class="brand" href="index.html" data-cursor="الرئيسية">' +
          '<span class="brand__ar">' + esc(C.store.name) + '</span>' +
          (C.store.nameLatin ? '<span class="brand__lat">' + esc(C.store.nameLatin) + '</span>' : '') +
        '</a>' +
        '<nav class="nav">' +
          '<a href="shop.html"' + (page === "shop" ? ' aria-current="page"' : "") + '>المتجر</a>' +
          '<a href="index.html#chapters">الخامات</a>' +
          '<a href="index.html#look">لوك بوك</a>' +
          '<a href="' + waLink("") + '" target="_blank" rel="noopener">تواصل</a>' +
        '</nav>' +
        '<div class="hdr__end">' +
          '<button class="cart-btn" id="cartBtn" aria-label="السلة">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>' +
            '<span class="cart-btn__n" id="cartN">0</span>' +
          '</button>' +
        '</div>' +
      '</header>';

    var foot =
      '<footer class="ftr">' +
        '<div class="ftr__word">' + esc(C.store.name) + '</div>' +
        '<div class="ftr__cols">' +
          '<div><h4>المتجر</h4>' +
            C.categories.filter(function (c) { return c.id !== "all"; }).map(function (c) {
              return '<a href="shop.html?c=' + encodeURIComponent(c.id) + '">' + esc(c.label) + '</a>';
            }).join("") +
          '</div>' +
          '<div><h4>مساعدة</h4>' +
            '<a href="checkout.html">الشحن والدفع</a>' +
            '<a href="product.html?id=' + encodeURIComponent(C.products[0].id) + '">دليل المقاسات</a>' +
            '<a href="' + waLink("") + '" target="_blank" rel="noopener">اسأل على واتساب</a>' +
          '</div>' +
          '<div><h4>تواصل</h4>' +
            '<a href="' + waLink("") + '" target="_blank" rel="noopener">واتساب</a>' +
            (C.links.phone ? '<a href="tel:' + esc(C.links.phone.replace(/\s/g, "")) + '">' + esc(C.links.phone) + '</a>' : '') +
            (C.links.email ? '<a href="mailto:' + esc(C.links.email) + '">' + esc(C.links.email) + '</a>' : '') +
            (C.links.instagram ? '<a href="' + esc(C.links.instagram) + '" target="_blank" rel="noopener">انستجرام</a>' : '') +
            (C.links.tiktok ? '<a href="' + esc(C.links.tiktok) + '" target="_blank" rel="noopener">تيك توك</a>' : '') +
          '</div>' +
        '</div>' +
        '<div class="ftr__end"><span>© ' + new Date().getFullYear() + ' ' + esc(C.store.name) + '</span><span>' + esc(C.store.tagline) + '</span></div>' +
      '</footer>' +
      '<div class="backdrop" id="backdrop"></div>' +
      '<aside class="drawer" id="drawer" aria-label="السلة">' +
        '<div class="drawer__top"><h3>السلة (<span id="drawerN">0</span>)</h3>' +
          '<button class="icon-btn" id="drawerClose" aria-label="اقفل">✕</button></div>' +
        '<div class="drawer__body" id="drawerBody"></div>' +
        '<div class="drawer__foot">' +
          '<div class="ship-bar"><i id="shipFill"></i></div>' +
          '<p class="muted" id="shipMsg" style="font-size:.78rem;margin-block-end:10px"></p>' +
          '<div class="row-between"><span>المجموع</span><span class="tot" id="drawerTotal">0</span></div>' +
          '<a class="btn btn--fill" href="checkout.html"><span>أكمل الأوردر</span><span class="btn__arrow">←</span></a>' +
        '</div>' +
      '</aside>';

    document.body.insertAdjacentHTML("afterbegin", head);
    document.body.insertAdjacentHTML("beforeend", foot);

    $("#cartBtn").addEventListener("click", openDrawer);
    $("#drawerClose").addEventListener("click", closeDrawer);
    $("#backdrop").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeDrawer(); });
  }

  function openDrawer() {
    renderCart();
    $("#drawer").classList.add("is-open");
    $("#backdrop").classList.add("is-on");
    document.body.classList.add("is-locked");
  }
  function closeDrawer() {
    $("#drawer").classList.remove("is-open");
    $("#backdrop").classList.remove("is-on");
    document.body.classList.remove("is-locked");
  }

  function renderCart() {
    var n = cartCount(), body = $("#drawerBody");
    if (!body) return;
    $("#cartN").textContent = n;
    $("#cartN").classList.toggle("is-on", n > 0);
    $("#drawerN").textContent = n;

    if (!cart.length) {
      body.innerHTML = '<p class="drawer__empty">السلة فاضية.<br><a href="shop.html" style="color:var(--accent)">شوف المجموعة</a></p>';
    } else {
      body.innerHTML = cart.map(function (i) {
        var p = product(i.id); if (!p) return "";
        return '<div class="ci">' +
          '<img class="ci__img" src="' + esc(p.images[0]) + '" alt="">' +
          '<div><div class="ci__name">' + esc(p.name) + '</div>' +
            '<div class="ci__opt">' + esc(i.size) + (i.color ? " · " + esc(i.color) : "") + '</div>' +
            '<div class="ci__qty"><button data-q="-1" data-key="' + esc(i.key) + '" aria-label="أقل">−</button>' +
            '<span>' + i.qty + '</span><button data-q="1" data-key="' + esc(i.key) + '" aria-label="أكتر">+</button></div>' +
          '</div>' +
          '<div class="ci__right"><span class="ci__price">' + money(p.price * i.qty) + '</span>' +
            '<button class="ci__rm" data-rm="' + esc(i.key) + '">شيل</button></div>' +
        '</div>';
      }).join("");
    }

    var s = subtotal(), sh = shippingCost();
    $("#drawerTotal").textContent = money(s + sh);
    var fill = $("#shipFill"), msg = $("#shipMsg");
    if (C.shipping.freeOver) {
      var left = Math.max(0, C.shipping.freeOver - s);
      fill.style.width = Math.min(100, (s / C.shipping.freeOver) * 100) + "%";
      msg.textContent = left > 0 && cart.length ? "فاضل " + money(left) + " والشحن يبقى مجاني" : (cart.length ? "الشحن مجاني على الأوردر ده" : "الشحن مجاني فوق " + money(C.shipping.freeOver));
    } else { fill.style.width = "0%"; msg.textContent = ""; }
  }

  document.addEventListener("click", function (e) {
    var q = e.target.closest("[data-q]"), rm = e.target.closest("[data-rm]");
    if (q) { setQty(q.getAttribute("data-key"), Number(q.getAttribute("data-q"))); }
    if (rm) { removeLine(rm.getAttribute("data-rm")); }
  });

  /* --------------------------------------------------------------- ماركي */
  function marquee() {
    var items = C.marquee && C.marquee.length ? C.marquee : [C.store.name];
    var group = items.map(function (t) { return '<span class="marq__item">' + esc(t) + '</span>'; }).join("");
    $$("[data-marquee]").forEach(function (el) {
      el.innerHTML = '<div class="marq__track"><div class="marq__group">' + group + '</div><div class="marq__group">' + group + '</div></div>';
    });
  }

  /* ---------------------------------------------------------------- كارت */
  function cardHTML(p, i) {
    var second = p.images[1] || p.images[0];
    return '<a class="card" href="product.html?id=' + encodeURIComponent(p.id) + '" data-cursor="شوف" data-reveal style="--d:' + (i % 3) * 90 + 'ms">' +
      '<div class="card__media">' +
        '<img class="a" src="' + esc(p.images[0]) + '" alt="' + esc(p.name) + '" loading="lazy">' +
        '<img class="b" src="' + esc(second) + '" alt="" loading="lazy">' +
        (p.badge ? '<span class="card__badge">' + esc(p.badge) + '</span>' : '') +
      '</div>' +
      '<div class="card__meta">' +
        '<span class="card__name"><span class="a">' + esc(p.name) + '</span><span class="b">شوف القطعة</span></span>' +
        '<span class="card__price">' + money(p.price) + (p.oldPrice ? '<s>' + money(p.oldPrice) + '</s>' : '') + '</span>' +
      '</div>' +
      '<div class="card__line"></div>' +
    '</a>';
  }

  function renderGrid(gridEl, chipsEl, countEl) {
    if (!gridEl) return;
    var active = "all";
    var qs = new URLSearchParams(location.search).get("c");
    if (qs) active = qs;

    function draw() {
      var list = C.products.filter(function (p) { return active === "all" || p.category === active; });
      gridEl.classList.toggle("grid--stagger", list.length > 3 && window.innerWidth > 560);
      gridEl.innerHTML = list.map(cardHTML).join("");
      if (countEl) countEl.textContent = list.length + " قطع";
      if (window.Motion && Motion.refresh) Motion.refresh(gridEl);
    }
    if (chipsEl) {
      chipsEl.innerHTML = C.categories.map(function (c) {
        return '<button class="chip' + (c.id === active ? " is-on" : "") + '" data-cat="' + esc(c.id) + '">' + esc(c.label) + '</button>';
      }).join("");
      chipsEl.addEventListener("click", function (e) {
        var b = e.target.closest("[data-cat]"); if (!b) return;
        active = b.getAttribute("data-cat");
        $$(".chip", chipsEl).forEach(function (x) { x.classList.toggle("is-on", x === b); });
        draw();
      });
    }
    draw();
  }

  /* --------------------------------------------------------------- الهيرو */
  function hero() {
    var h1 = $("#heroTitle"); if (!h1) return;
    h1.innerHTML = C.hero.lines.map(function (ln, i) {
      return '<span class="ln" style="--d:' + (i * 120) + 'ms"><i>' + esc(ln) + '</i></span>';
    }).join("");
    $("#heroIntro").textContent = C.hero.intro;
    $("#heroCity").textContent = C.store.city;
    $("#heroSeason").textContent = C.store.season;
    var img = $("#heroImg");
    if (img && C.hero.image) { img.src = C.hero.image; }
    var tag = $(".hero__tag");
    if (tag && C.products[0]) tag.textContent = C.products[0].name + " — " + money(C.products[0].price);
    var about = $("#aboutText");
    if (about) about.textContent = C.store.description;
    var sn = $("#shipNote");
    if (sn) sn.textContent = C.shipping.note + " " + C.shipping.returns;
    fitLines(h1, 30);
    setTimeout(function () {
      var h = $("#hero"); if (h) h.classList.add("is-ready");
      fitLines(h1, 30);
    }, 300);
  }

  /* ------------------------------------------------------------- الفصول */
  function chapters() {
    var host = $("#chapters"); if (!host) return;
    var ch = C.chapters || []; if (!ch.length) { host.remove(); return; }
    host.innerHTML = '<div class="pin__sticky">' +
      '<div class="pin__media">' + ch.map(function (c) {
        return '<img src="' + esc(c.image) + '" alt="' + esc(c.title) + '" loading="lazy">';
      }).join("") + '</div>' +
      '<div class="pin__copy">' + ch.map(function (c, i) {
        var p = c.product ? product(c.product) : null;
        return '<div class="ch">' +
          '<span class="ch__n">' + esc(c.kicker) + '</span>' +
          '<h3>' + esc(c.title) + '</h3>' +
          '<p>' + esc(c.copy) + '</p>' +
          (p ? '<a class="ch__link" href="product.html?id=' + encodeURIComponent(p.id) + '" data-cursor="شوف">' +
              esc(p.name) + " — " + money(p.price) + ' <span aria-hidden="true">←</span></a>' : '') +
        '</div>';
      }).join("") + '</div>' +
      '<div class="pin__bar"><span>الفصول</span><i></i><span id="pinN">01</span></div>' +
    '</div>';
  }

  /* ------------------------------------------------------------ اللوك بوك */
  function lookbook() {
    var track = $("#lookTrack"); if (!track) return;
    track.innerHTML = (C.lookbook || []).map(function (l) {
      return '<div class="look__slide">' +
        '<figure><img src="' + esc(l.image) + '" alt="' + esc(l.title) + '" loading="lazy"></figure>' +
        '<div class="look__cap"><b>' + esc(l.title) + '</b><span>' + esc(l.note) + '</span></div>' +
      '</div>';
    }).join("");
  }

  /* ----------------------------------------------------------- صفحة المنتج */
  function pdp() {
    var id = new URLSearchParams(location.search).get("id") || (C.products[0] && C.products[0].id);
    var p = product(id);
    if (!p) { location.replace("shop.html"); return; }
    document.title = p.name + " — " + C.store.name;

    var size = p.sizes[Math.min(1, p.sizes.length - 1)] || "";
    var color = p.colors && p.colors[0] ? p.colors[0].name : "";
    var qty = 1;

    $("#pdpMedia").innerHTML = p.images.map(function (src, i) {
      return '<div class="pdp__plate"><img src="' + esc(src) + '" alt="' + esc(p.name) + (i ? " — صورة تانية" : "") + '" data-parallax="' + (i ? "0.05" : "0.08") + '" data-zoom></div>';
    }).join("");
    $("#crumb").textContent = p.name;
    $("#pName").textContent = p.name;
    $("#pLat").textContent = p.latin || "";
    $("#pPrice").innerHTML = money(p.price) + (p.oldPrice ? "<s>" + money(p.oldPrice) + "</s>" : "");
    $("#pShort").textContent = p.short || "";
    $("#pColorName").textContent = color;
    $("#pMeta1").textContent = C.shipping.note;
    $("#pMeta2").textContent = C.shipping.returns;

    $("#pSizes").innerHTML = p.sizes.map(function (s) {
      return '<button class="size' + (s === size ? " is-on" : "") + '" data-size="' + esc(s) + '">' + esc(s) + '</button>';
    }).join("");
    $("#pColors").innerHTML = (p.colors || []).map(function (c) {
      return '<button class="color' + (c.name === color ? " is-on" : "") + '" data-color="' + esc(c.name) + '" style="background:' + esc(c.hex) + '" aria-label="' + esc(c.name) + '"></button>';
    }).join("");

    $("#pSizes").addEventListener("click", function (e) {
      var b = e.target.closest("[data-size]"); if (!b) return;
      size = b.getAttribute("data-size");
      $$(".size", $("#pSizes")).forEach(function (x) { x.classList.toggle("is-on", x === b); });
    });
    $("#pColors").addEventListener("click", function (e) {
      var b = e.target.closest("[data-color]"); if (!b) return;
      color = b.getAttribute("data-color");
      $("#pColorName").textContent = color;
      $$(".color", $("#pColors")).forEach(function (x) { x.classList.toggle("is-on", x === b); });
    });
    $$("[data-q]").forEach(function (b) {
      b.addEventListener("click", function () {
        qty = Math.max(1, qty + Number(b.getAttribute("data-q")));
        $("#pQty").textContent = qty;
      });
    });

    var acc = [
      { t: "الوصف", b: "<p>" + esc(p.description || p.short || "") + "</p>" },
      { t: "التفاصيل والخامة", b: "<ul>" + (p.details || []).map(function (d) { return "<li>" + esc(d) + "</li>"; }).join("") + "</ul>" },
      { t: "العناية بالقطعة", b: "<p>" + esc(p.care || "") + "</p>" },
      { t: "الشحن والاسترجاع", b: "<p>" + esc(C.shipping.note) + "</p><p>" + esc(C.shipping.returns) + "</p>" }
    ];
    $("#pAcc").innerHTML = acc.map(function (a, i) {
      return "<details" + (i === 0 ? " open" : "") + "><summary>" + esc(a.t) + "</summary>" +
        '<div class="acc__body"><div class="acc__inner">' + a.b + "</div></div></details>";
    }).join("");

    function add() { addToCart(p.id, size, color, qty); }
    $("#pAdd").addEventListener("click", add);
    $("#bbAdd").addEventListener("click", add);
    $("#bbName").textContent = p.name;
    $("#bbPrice").textContent = money(p.price);
    $("#pWa").addEventListener("click", function () {
      var txt = "أهلاً " + C.store.name + "، عايز أطلب:\n" + p.name + "\nمقاس: " + size + (color ? " | لون: " + color : "") + "\nالكمية: " + qty + "\nالسعر: " + money(p.price * qty);
      window.open(waLink(txt), "_blank", "noopener");
    });

    var sg = $("#sizeGuide");
    $("#sizeGuideBtn").addEventListener("click", function () { if (sg.showModal) sg.showModal(); });
    $("#sgClose").addEventListener("click", function () { sg.close(); });

    /* الشريط السفلي في الموبايل */
    var bar = $("#buybar"), buy = $(".pdp__buy");
    if (bar && buy) {
      var onScroll = function () {
        var r = buy.getBoundingClientRect();
        bar.classList.toggle("is-on", r.bottom < 0 || r.top > window.innerHeight);
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      onScroll();
    }

    var rel = C.products.filter(function (x) { return x.id !== p.id; }).slice(0, 3);
    var rg = $("#related");
    if (rg) { rg.innerHTML = rel.map(cardHTML).join(""); }
  }

  /* -------------------------------------------------------- صفحة الأوردر */
  function checkout() {
    var items = $("#coItems"); if (!items) return;
    $("#coNote").textContent = C.order.thankYouNote || "";
    $("#coShipNote").textContent = C.shipping.note;

    if (!cart.length) {
      items.innerHTML = '<p class="muted" style="font-size:.88rem">السلة فاضية. <a href="shop.html" style="color:var(--accent)">شوف المجموعة</a></p>';
    } else {
      items.innerHTML = cart.map(function (i) {
        var p = product(i.id); if (!p) return "";
        return '<div class="si"><img src="' + esc(p.images[0]) + '" alt="">' +
          '<div><div>' + esc(p.name) + '</div><div class="muted" style="font-size:.76rem">' + esc(i.size) + (i.color ? " · " + esc(i.color) : "") + " × " + i.qty + '</div></div>' +
          '<span>' + money(p.price * i.qty) + '</span></div>';
      }).join("");
    }
    var s = subtotal(), sh = shippingCost();
    $("#coSub").textContent = money(s);
    $("#coShip").textContent = sh ? money(sh) : (cart.length ? "مجاني" : "—");
    $("#coTot").textContent = money(s + sh);

    $$(".pay label").forEach(function (l) {
      l.addEventListener("click", function () {
        $$(".pay label").forEach(function (x) { x.classList.remove("is-on"); });
        l.classList.add("is-on");
      });
    });

    function bad(id) { var f = $("#f-" + id); if (f) f.classList.add("field--err"); }
    function good(id) { var f = $("#f-" + id); if (f) f.classList.remove("field--err"); }

    $("#coForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("#name").value.trim();
      var phone = $("#phone").value.replace(/\s|-/g, "");
      var gov = $("#gov").value;
      var city = $("#city").value.trim();
      var addr = $("#addr").value.trim();
      var notes = $("#notes").value.trim();
      var pay = (document.querySelector('input[name="pay"]:checked') || {}).value || "الدفع عند الاستلام";

      var ok = true;
      if (name.length < 2) { bad("name"); ok = false; } else good("name");
      if (!/^(\+?\d{9,15})$/.test(phone)) { bad("phone"); ok = false; } else good("phone");
      if (!gov) { bad("gov"); ok = false; } else good("gov");
      if (city.length < 2) { bad("city"); ok = false; } else good("city");
      if (addr.length < 5) { bad("addr"); ok = false; } else good("addr");
      if (!cart.length) { openDrawer(); return; }
      if (!ok) { var first = $(".field--err input, .field--err select"); if (first) first.focus(); return; }

      var lines = ["أوردر جديد من " + C.store.name, ""];
      cart.forEach(function (i) {
        var p = product(i.id); if (!p) return;
        lines.push("• " + p.name + (i.size ? " — مقاس " + i.size : "") + (i.color ? " / " + i.color : "") + " × " + i.qty + " = " + money(p.price * i.qty));
      });
      lines.push("");
      lines.push("المجموع: " + money(s));
      lines.push("الشحن: " + (sh ? money(sh) : "مجاني"));
      lines.push("الإجمالي: " + money(s + sh));
      lines.push("");
      lines.push("الاسم: " + name);
      lines.push("الموبايل: " + phone);
      lines.push("المحافظة: " + gov + " — " + city);
      lines.push("العنوان: " + addr);
      if (notes) lines.push("ملاحظات: " + notes);
      lines.push("الدفع: " + pay);

      var text = lines.join("\n");
      if (C.order.emailEndpoint) {
        try {
          fetch(C.order.emailEndpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text }) });
        } catch (err) {}
      }
      window.open(waLink(text), "_blank", "noopener");
    });
  }

  /* ---------------------------------------------------------------- تشغيل */
  shell();
  marquee();
  renderCart();
  if (page === "home") {
    hero();
    chapters();
    lookbook();
    renderGrid($("#homeGrid"), $("#homeChips"), null);
  }
  if (page === "shop") renderGrid($("#grid"), $("#chips"), $("#count"));
  if (page === "product") pdp();
  if (page === "checkout") checkout();

  if (window.Motion) window.Motion.init();
})();
