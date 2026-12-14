/* ============================================================================
   نَسيج — المحرّك
   الملف ده بيشغّل المتجر: بيرسم المنتجات، السلة، صفحة المنتج، وإتمام الطلب.
   مش محتاج تلمسه. كل اللي هتعدّله في ملف config.js
   ========================================================================== */
(function () {
  "use strict";

  var S = window.STORE;
  if (!S) { console.error("config.js مش متحمّل"); return; }

  /* ------------------------------- أدوات صغيرة ------------------------- */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function cfg(path) {
    return path.split(".").reduce(function (o, k) { return (o == null ? undefined : o[k]); }, S);
  }
  function money(n) {
    return new Intl.NumberFormat("en-US").format(Math.round(n)) + " " + S.money.currency;
  }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var storage = {
    get: function (k, fb) {
      try { var v = localStorage.getItem("naseej." + k); return v ? JSON.parse(v) : fb; }
      catch (e) { return fb; }
    },
    set: function (k, v) {
      try { localStorage.setItem("naseej." + k, JSON.stringify(v)); } catch (e) {}
    }
  };

  /* ------------------------------- الأيقونات --------------------------- */
  var ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>',
    heart: '<path d="M12 20s-7-4.35-7-9a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 4.65-7 9-7 9z"/>',
    bag: '<path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    truck: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17.5" cy="18" r="1.6"/>',
    cotton: '<path d="M12 4a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.6A3 3 0 0 1 12 17a3 3 0 0 1-4.5-4.4A3 3 0 0 1 9 7a3 3 0 0 1 3-3z"/><path d="M12 17v4"/>',
    swap: '<path d="M4 9h13l-3-3"/><path d="M20 15H7l3 3"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    whatsapp: '<path d="M20 11.7A8 8 0 0 1 8.4 19L4 20l1.1-4.3A8 8 0 1 1 20 11.7z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5.6 0 1-.5 1-1l-.2-.9-1.6-.6-.8.8a5.6 5.6 0 0 1-2.2-2.2l.8-.8-.6-1.6-.9-.2c-.5 0-1 .4-1 1z"/>',
    arrow: '<path d="M14 6l-6 6 6 6"/>'
  };
  function icon(name, cls) {
    return '<svg class="icon ' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || "") + "</svg>";
  }

  /* ------------------------------- الحالة ------------------------------ */
  var state = {
    cart: storage.get("cart", []),
    favs: storage.get("favs", []),
    cat: "all",
    q: "",
    sort: "featured",
    theme: storage.get("theme", null) || (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
  };

  function productById(id) {
    return (S.products || []).filter(function (p) { return p.id === id; })[0] || null;
  }
  function catName(id) {
    var c = (S.categories || []).filter(function (x) { return x.id === id; })[0];
    return c ? c.name : "";
  }
  function sizeLabel(size) {
    if (!size) return "";
    return size.indexOf("مقاس") === 0 ? size : "مقاس " + size;
  }
  function cartCount() {
    return state.cart.reduce(function (n, it) { return n + it.qty; }, 0);
  }
  function cartSubtotal() {
    return state.cart.reduce(function (n, it) {
      var p = productById(it.id);
      return n + (p ? p.price * it.qty : 0);
    }, 0);
  }
  function shippingFor(sub) {
    var m = S.money;
    if (!m.shippingCost) return 0;
    if (m.freeShippingFrom > 0 && sub >= m.freeShippingFrom) return 0;
    return m.shippingCost;
  }
  function saveCart() { storage.set("cart", state.cart); renderCounts(); renderCart(); }
  function saveFavs() { storage.set("favs", state.favs); renderCounts(); renderFavs(); }

  /* ------------------------------- تنبيه ------------------------------- */
  var toastTimer;
  function toast(msg) {
    var t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-open");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("is-open"); }, 2600);
  }

  /* ------------------------------- السلة ------------------------------- */
  function addToCart(id, size, color, qty) {
    var p = productById(id);
    if (!p) return;
    var sz = size || (p.sizes && p.sizes.length === 1 ? p.sizes[0] : "");
    var cl = color || (p.colors && p.colors.length ? p.colors[0].name : "");
    var found = state.cart.filter(function (it) {
      return it.id === id && it.size === sz && it.color === cl;
    })[0];
    if (found) found.qty += qty || 1;
    else state.cart.push({ id: id, size: sz, color: cl, qty: qty || 1 });
    saveCart();
    toast("اتضاف للسلة" + (sz ? " — مقاس " + sz : ""));
  }
  function setQty(idx, delta) {
    var it = state.cart[idx];
    if (!it) return;
    it.qty += delta;
    if (it.qty < 1) state.cart.splice(idx, 1);
    saveCart();
  }
  function removeItem(idx) { state.cart.splice(idx, 1); saveCart(); }

  function renderCounts() {
    var c = cartCount();
    $$("[data-count='cart']").forEach(function (n) {
      n.textContent = c;
      n.setAttribute("data-empty", c === 0 ? "true" : "false");
    });
    var f = state.favs.length;
    $$("[data-count='favs']").forEach(function (n) {
      n.textContent = f;
      n.setAttribute("data-empty", f === 0 ? "true" : "false");
    });
  }

  function lineItemHTML(it, idx) {
    var p = productById(it.id);
    if (!p) return "";
    var meta = [it.size ? sizeLabel(it.size) : "", it.color || ""].filter(Boolean).join(" · ");
    return '' +
      '<div class="line-item">' +
        '<a href="product.html?id=' + encodeURIComponent(p.id) + '"><img src="' + esc(p.images[0]) + '" alt="' + esc(p.name) + '" loading="lazy"></a>' +
        '<div class="line-item__body">' +
          '<div class="line-item__name">' + esc(p.name) + "</div>" +
          (meta ? '<div class="line-item__meta">' + esc(meta) + "</div>" : "") +
          '<div class="line-item__row">' +
            '<div class="qty">' +
              '<button type="button" data-qty="' + idx + '" data-dir="1" aria-label="زيادة">' + icon("plus", "icon--sm") + "</button>" +
              "<span>" + it.qty + "</span>" +
              '<button type="button" data-qty="' + idx + '" data-dir="-1" aria-label="تقليل">' + icon("minus", "icon--sm") + "</button>" +
            "</div>" +
            '<span class="price">' + money(p.price * it.qty) + "</span>" +
          "</div>" +
          '<button type="button" class="line-item__remove" data-remove="' + idx + '">شيل من السلة</button>' +
        "</div>" +
      "</div>";
  }

  function renderCart() {
    var body = $("#cart-body");
    var foot = $("#cart-foot");
    if (!body) return;
    if (!state.cart.length) {
      body.innerHTML = '<div class="cart-empty"><p>السلة فاضية لسه.</p><a class="btn btn--ghost btn--sm" href="index.html#shop">اتفرج على القطع</a></div>';
      foot.innerHTML = "";
      return;
    }
    body.innerHTML = state.cart.map(lineItemHTML).join("");
    var sub = cartSubtotal();
    var ship = shippingFor(sub);
    var free = S.money.freeShippingFrom > 0;
    var remain = Math.max(0, S.money.freeShippingFrom - sub);
    var pct = free && S.money.freeShippingFrom > 0 ? Math.min(100, (sub / S.money.freeShippingFrom) * 100) : 100;
    foot.innerHTML = '' +
      '<div class="ship-bar">' +
        "<p>" + (free && remain > 0
          ? "فاضل " + money(remain) + " وتوصلك مجانًا"
          : (free ? "شحن مجاني ✓" : "الشحن " + money(ship))) + "</p>" +
        '<div class="ship-bar__track"><div class="ship-bar__fill" style="width:' + pct + '%"></div></div>' +
      "</div>" +
      '<div class="sum-row sum-row--muted"><span>الشحن</span><span>' + (ship === 0 ? "مجاني" : money(ship)) + "</span></div>" +
      '<div class="sum-row sum-row--total"><span>الإجمالي</span><span class="price">' + money(sub + ship) + "</span></div>" +
      '<a class="btn btn--primary btn--wide" href="checkout.html">إتمام الطلب</a>' +
      '<button type="button" class="btn btn--ghost btn--wide btn--sm" style="margin-top:8px" data-action="close">كمّل تسوق</button>';
  }

  function renderFavs() {
    var body = $("#favs-body");
    if (!body) return;
    var items = state.favs.map(productById).filter(Boolean);
    if (!items.length) {
      body.innerHTML = '<div class="cart-empty"><p>مفيش قطع في المفضلة.</p><a class="btn btn--ghost btn--sm" href="index.html#shop">اتفرج على القطع</a></div>';
      return;
    }
    body.innerHTML = items.map(function (p) {
      return '' +
        '<div class="line-item">' +
          '<a href="product.html?id=' + encodeURIComponent(p.id) + '"><img src="' + esc(p.images[0]) + '" alt="' + esc(p.name) + '" loading="lazy"></a>' +
          '<div class="line-item__body">' +
            '<div class="line-item__name">' + esc(p.name) + "</div>" +
            '<div class="line-item__row"><span class="price">' + money(p.price) + "</span></div>" +
            '<div class="line-item__row">' +
              '<button type="button" class="btn btn--ink btn--sm" data-quick-add="' + esc(p.id) + '">أضف للسلة</button>' +
              '<button type="button" class="line-item__remove" data-unfav="' + esc(p.id) + '">شيل</button>' +
            "</div>" +
          "</div>" +
        "</div>";
    }).join("");
  }

  /* ------------------------------- الكروت ------------------------------ */
  function cardHTML(p) {
    var badge = "";
    if (p.badge) badge = '<span class="card__badge' + (p.oldPrice ? " card__badge--sale" : "") + '">' + esc(p.badge) + "</span>";
    var price = '<span class="card__price price' + (p.oldPrice ? " price--sale" : "") + '">' + money(p.price) +
      (p.oldPrice ? '<span class="price--old">' + money(p.oldPrice) + "</span>" : "") + "</span>";
    var fav = state.favs.indexOf(p.id) > -1;
    return '' +
      '<article class="card" data-id="' + esc(p.id) + '" style="--i:' + (S.products || []).indexOf(p) % 8 + '">' +
        '<div class="card__frame">' +
          '<a class="card__media" href="product.html?id=' + encodeURIComponent(p.id) + '" aria-label="' + esc(p.name) + '">' +
            '<img src="' + esc(p.images[0]) + '" alt="' + esc(p.name) + '" loading="lazy" width="900" height="1125">' +
            badge +
          "</a>" +
          '<button type="button" class="card__fav" data-fav="' + esc(p.id) + '" aria-pressed="' + fav + '" aria-label="أضف للمفضلة">' + icon("heart", "icon--sm") + "</button>" +
          '<button type="button" class="card__add" data-quick-add="' + esc(p.id) + '" aria-label="أضف للسلة">' + icon("plus", "icon--sm") + '<span class="card__add-txt">أضف للسلة</span></button>' +
        "</div>" +
        '<div class="card__row"><h3 class="card__name"><a href="product.html?id=' + encodeURIComponent(p.id) + '">' + esc(p.name) + "</a></h3>" + price + "</div>" +
      "</article>";
  }

  function filteredProducts() {
    var list = (S.products || []).slice();
    if (state.cat !== "all") list = list.filter(function (p) { return p.category === state.cat; });
    if (state.q.trim()) {
      var q = state.q.trim().toLowerCase();
      list = list.filter(function (p) {
        return (p.name + " " + (p.short || "") + " " + catName(p.category)).toLowerCase().indexOf(q) > -1;
      });
    }
    if (state.sort === "price-asc") list.sort(function (a, b) { return a.price - b.price; });
    else if (state.sort === "price-desc") list.sort(function (a, b) { return b.price - a.price; });
    else if (state.sort === "new") list.sort(function (a, b) { return (b.badge === "جديد" ? 1 : 0) - (a.badge === "جديد" ? 1 : 0); });
    else list.sort(function (a, b) { return (b.featured ? 1 : 0) - (a.featured ? 1 : 0); });
    return list;
  }

  function renderGrid() {
    var grid = $("#grid");
    if (!grid) return;
    var list = filteredProducts();
    grid.innerHTML = list.map(cardHTML).join("");
    var empty = $("#grid-empty");
    if (empty) empty.hidden = list.length > 0;
    $$("[data-count='results']").forEach(function (n) { n.textContent = list.length + " قطعة"; });
  }

  function renderChips(targets) {
    var html = (S.categories || []).map(function (c) {
      return '<button type="button" class="chip" data-cat="' + esc(c.id) + '" aria-pressed="' + (state.cat === c.id) + '">' + esc(c.name) + "</button>";
    }).join("");
    targets.forEach(function (t) { var el = $(t); if (el) el.innerHTML = html; });
  }

  /* ------------------------------- الهيدر ------------------------------ */
  function renderHeader() {
    var host = $("#app-header");
    if (!host) return;
    var b = S.brand;
    var announceHost = $("#app-announce");
    if (announceHost) announceHost.innerHTML = '<div class="announce"><p>' + esc(b.announcement) + "</p></div>";
    var logo = b.logo
      ? '<img src="' + esc(b.logo) + '" alt="' + esc(b.name) + '">'
      : '<span class="wordmark__ar">' + esc(b.name) + '</span><span class="wordmark__lat">' + esc(b.latin) + "</span>";
    host.innerHTML = '' +
      '<header class="site-header" id="site-header">' +
        '<div class="container header__inner">' +
          '<a class="wordmark" href="index.html" aria-label="' + esc(b.name) + '">' + logo + "</a>" +
          '<nav class="nav">' +
            '<a href="index.html#shop">المتجر</a>' +
            '<a href="index.html#fabric">القماش</a>' +
            '<a href="#" data-open="size">دليل المقاسات</a>' +
            '<a href="#contact">تواصل</a>' +
          "</nav>" +
          '<div class="actions">' +
            '<button type="button" class="icon-btn" data-open="search" aria-label="بحث">' + icon("search") + "</button>" +
            '<button type="button" class="icon-btn" data-open="favs" aria-label="المفضلة">' + icon("heart") + '<span class="count" data-count="favs" data-empty="true">0</span></button>' +
            '<button type="button" class="icon-btn" data-open="cart" aria-label="السلة">' + icon("bag") + '<span class="count" data-count="cart" data-empty="true">0</span></button>' +
            '<button type="button" class="icon-btn" data-theme-toggle aria-label="الوضع الليلي">' + icon("moon") + "</button>" +
          "</div>" +
        "</div>" +
        '<div class="chips-strip" id="chips-strip"></div>' +
      "</header>";
    renderChips(["#chips-strip"]);
  }

  function renderFooter() {
    var host = $("#app-footer");
    if (!host) return;
    var b = S.brand, c = S.contact;
    var socials = [
      c.whatsapp ? '<li><a href="https://wa.me/' + esc(c.whatsapp) + '" target="_blank" rel="noopener">واتساب</a></li>' : "",
      c.instagram ? '<li><a href="' + esc(c.instagram) + '" target="_blank" rel="noopener">إنستجرام</a></li>' : "",
      c.facebook ? '<li><a href="' + esc(c.facebook) + '" target="_blank" rel="noopener">فيسبوك</a></li>' : "",
      c.tiktok ? '<li><a href="' + esc(c.tiktok) + '" target="_blank" rel="noopener">تيك توك</a></li>' : ""
    ].filter(Boolean).join("");
    host.innerHTML = '' +
      '<footer class="site-footer" id="contact">' +
        '<div class="container">' +
          '<div class="footer__top">' +
            '<div class="footer__brand">' +
              '<a class="wordmark" href="index.html"><span class="wordmark__ar">' + esc(b.name) + '</span><span class="wordmark__lat">' + esc(b.latin) + "</span></a>" +
              "<p>" + esc(b.description) + "</p>" +
            "</div>" +
            '<div class="footer__cols">' +
              '<div class="footer__col"><h3>تسوّق</h3><ul>' +
                (S.categories || []).filter(function (x) { return x.id !== "all"; }).map(function (x) {
                  return '<li><a href="index.html#shop" data-cat-link="' + esc(x.id) + '">' + esc(x.name) + "</a></li>";
                }).join("") +
              "</ul></div>" +
              '<div class="footer__col"><h3>المساعدة</h3><ul>' +
                '<li><a href="#" data-open="size">دليل المقاسات</a></li>' +
                '<li><a href="index.html#fabric">عن القماش</a></li>' +
                '<li><a href="#" data-open="ship">الشحن والاسترجاع</a></li>' +
                '<li><a href="https://wa.me/' + esc(c.whatsapp) + '" target="_blank" rel="noopener">كلمنا على واتساب</a></li>' +
              "</ul></div>" +
              '<div class="footer__col"><h3>تواصل</h3><ul>' +
                (socials || "") +
                (c.email ? '<li><a href="mailto:' + esc(c.email) + '">' + esc(c.email) + "</a></li>" : "") +
                (c.address ? "<li><span style=\"font-size:.88rem;opacity:.85\">" + esc(c.address) + "</span></li>" : "") +
                (c.hours ? "<li><span style=\"font-size:.88rem;opacity:.85\">" + esc(c.hours) + "</span></li>" : "") +
              "</ul></div>" +
            "</div>" +
          "</div>" +
          '<div class="footer__bottom">' +
            "<span>© " + new Date().getFullYear() + " " + esc(b.name) + " — كل الحقوق محفوظة.</span>" +
            "<span>الدفع عند الاستلام · شحن لكل المحافظات</span>" +
          "</div>" +
        "</div>" +
      "</footer>";
  }

  /* ------------------------------- النوافذ ----------------------------- */
  function renderChrome() {
    var host = $("#app-chrome");
    if (!host) return;
    host.innerHTML = '' +
      '<div class="overlay" id="overlay"></div>' +
      '<aside class="drawer" id="drawer" aria-hidden="true">' +
        '<div class="drawer__head"><h2 id="drawer-title">السلة</h2>' +
          '<button type="button" class="icon-btn" data-action="close" aria-label="إغلاق">' + icon("close") + "</button></div>" +
        '<div class="drawer__body" id="cart-body"></div>' +
        '<div class="drawer__body" id="favs-body" hidden></div>' +
        '<div class="drawer__foot" id="cart-foot"></div>' +
      "</aside>" +
      '<div class="modal" id="search-modal" aria-hidden="true">' +
        '<div class="modal__head"><h2>دوّر على قطعة</h2>' +
          '<button type="button" class="icon-btn" data-action="close" aria-label="إغلاق">' + icon("close") + "</button></div>" +
        '<div class="modal__body">' +
          '<div class="search-field">' + icon("search") +
            '<input type="search" id="search-input" placeholder="اكتب اسم القطعة…" autocomplete="off"></div>' +
          '<div class="search-results" id="search-results"></div>' +
        "</div>" +
      "</div>" +
      '<div class="modal" id="size-modal" aria-hidden="true">' +
        '<div class="modal__head"><h2>دليل المقاسات</h2>' +
          '<button type="button" class="icon-btn" data-action="close" aria-label="إغلاق">' + icon("close") + "</button></div>" +
        '<div class="modal__body">' +
          '<table class="table"><thead><tr>' +
            (S.sizeGuide.columns || []).map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") +
          "</tr></thead><tbody>" +
            (S.sizeGuide.rows || []).map(function (r) {
              return "<tr>" + r.map(function (cell) { return "<td>" + esc(cell) + "</td>"; }).join("") + "</tr>";
            }).join("") +
          "</tbody></table>" +
          (S.sizeGuide.note ? '<p class="note">' + esc(S.sizeGuide.note) + "</p>" : "") +
          '<a class="btn btn--primary btn--wide" style="margin-top:18px" target="_blank" rel="noopener" href="https://wa.me/' + esc(S.contact.whatsapp) + "?text=" + encodeURIComponent("محتاج مساعدة في اختيار المقاس") + '">اسألنا على واتساب</a>' +
        "</div>" +
      "</div>" +
      '<div class="modal" id="ship-modal" aria-hidden="true">' +
        '<div class="modal__head"><h2>الشحن والاسترجاع</h2>' +
          '<button type="button" class="icon-btn" data-action="close" aria-label="إغلاق">' + icon("close") + "</button></div>" +
        '<div class="modal__body">' +
          "<p style=\"font-size:.9rem\">" + esc(S.delivery.note) + "</p>" +
          "<p style=\"font-size:.9rem;margin-top:14px\">" + esc(S.delivery.returns) + "</p>" +
        "</div>" +
      "</div>" +
      '<div class="modal" id="size-pick" aria-hidden="true">' +
        '<div class="modal__head"><h2 id="size-pick-title">اختار المقاس</h2>' +
          '<button type="button" class="icon-btn" data-action="close" aria-label="إغلاق">' + icon("close") + "</button></div>" +
        '<div class="modal__body"><div class="sizes" id="size-pick-list"></div></div>' +
      "</div>" +
      '<div class="toast" id="toast" role="status"></div>';
  }

  var lastFocus = null;
  function openDrawer(kind) {
    var d = $("#drawer");
    $("#drawer-title").textContent = kind === "favs" ? "المفضلة" : "السلة";
    $("#cart-body").hidden = kind === "favs";
    $("#cart-foot").hidden = kind === "favs";
    $("#favs-body").hidden = kind !== "favs";
    if (kind === "favs") renderFavs();
    d.setAttribute("aria-hidden", "false");
    d.classList.add("is-open");
    $("#overlay").classList.add("is-open");
    document.body.classList.add("is-locked");
  }
  function openModal(id) {
    var m = $("#" + id);
    if (!m) return;
    m.setAttribute("aria-hidden", "false");
    m.classList.add("is-open");
    $("#overlay").classList.add("is-open");
    document.body.classList.add("is-locked");
    var input = m.querySelector("input");
    if (input) setTimeout(function () { input.focus(); }, 60);
  }
  function closeAll() {
    $$(".drawer, .modal").forEach(function (el) {
      el.classList.remove("is-open");
      el.setAttribute("aria-hidden", "true");
    });
    var ov = $("#overlay");
    if (ov) ov.classList.remove("is-open");
    document.body.classList.remove("is-locked");
  }

  function openSizePicker(id) {
    var p = productById(id);
    if (!p) return;
    if (!p.sizes || p.sizes.length <= 1) { addToCart(id); openDrawer("cart"); return; }
    $("#size-pick-title").textContent = p.name;
    $("#size-pick-list").innerHTML = p.sizes.map(function (s) {
      return '<button type="button" class="size" data-pick-size="' + esc(s) + '" data-pick-id="' + esc(id) + '">' + esc(s) + "</button>";
    }).join("");
    openModal("size-pick");
  }

  /* ------------------------------- البحث ------------------------------- */
  function renderSearch(q) {
    var box = $("#search-results");
    if (!box) return;
    var list = (S.products || []).filter(function (p) {
      if (!q.trim()) return true;
      return (p.name + " " + (p.short || "")).toLowerCase().indexOf(q.trim().toLowerCase()) > -1;
    }).slice(0, 6);
    if (!list.length) { box.innerHTML = '<p class="note">مفيش نتائج. جرّب كلمة تانية.</p>'; return; }
    box.innerHTML = list.map(function (p) {
      return '<a class="search-hit" href="product.html?id=' + encodeURIComponent(p.id) + '">' +
        '<img src="' + esc(p.images[0]) + '" alt="">' +
        "<b>" + esc(p.name) + "</b>" +
        '<span class="price">' + money(p.price) + "</span></a>";
    }).join("");
  }

  /* ------------------------------- التمرير ----------------------------- */
  function initScroll() {
    var header = $("#site-header");
    if (!header) return;
    var onScroll = function () {
      header.classList.toggle("is-stuck", window.scrollY > 6);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }
  /* ------------------------------- الثيم ------------------------------- */
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", state.theme === "dark" ? "#14140f" : "#f6f2ea");
    $$("[data-theme-toggle]").forEach(function (b) {
      b.innerHTML = icon(state.theme === "dark" ? "sun" : "moon");
    });
  }

  /* ------------------------------- الربط العام ------------------------- */
  function bindGlobal() {
    document.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target.closest("[data-open],[data-action],[data-fav],[data-quick-add],[data-qty],[data-remove],[data-unfav],[data-cat],[data-cat-link],[data-pick-size],[data-theme-toggle]") : null;
      if (!t) return;

      if (t.hasAttribute("data-theme-toggle")) {
        state.theme = state.theme === "dark" ? "light" : "dark";
        storage.set("theme", state.theme);
        applyTheme();
        return;
      }
      if (t.hasAttribute("data-open")) {
        e.preventDefault();
        var kind = t.getAttribute("data-open");
        if (kind === "cart" || kind === "favs") openDrawer(kind);
        else if (kind === "search") { openModal("search-modal"); renderSearch($("#search-input").value || ""); }
        else if (kind === "size") openModal("size-modal");
        else if (kind === "ship") openModal("ship-modal");
        return;
      }
      if (t.hasAttribute("data-action") && t.getAttribute("data-action") === "close") {
        e.preventDefault();
        closeAll();
        return;
      }
      if (t.hasAttribute("data-fav")) {
        e.preventDefault();
        var id = t.getAttribute("data-fav");
        var i = state.favs.indexOf(id);
        if (i > -1) state.favs.splice(i, 1); else state.favs.push(id);
        t.setAttribute("aria-pressed", state.favs.indexOf(id) > -1 ? "true" : "false");
        saveFavs();
        toast(state.favs.indexOf(id) > -1 ? "اتضاف للمفضلة" : "اتشال من المفضلة");
        return;
      }
      if (t.hasAttribute("data-quick-add")) {
        e.preventDefault();
        var qid = t.getAttribute("data-quick-add");
        var qp = productById(qid);
        if (qp && qp.sizes && qp.sizes.length <= 1) { addToCart(qid); openDrawer("cart"); }
        else openSizePicker(qid);
        return;
      }
      if (t.hasAttribute("data-pick-size")) {
        addToCart(t.getAttribute("data-pick-id"), t.getAttribute("data-pick-size"));
        closeAll();
        openDrawer("cart");
        return;
      }
      if (t.hasAttribute("data-qty")) { setQty(parseInt(t.getAttribute("data-qty"), 10), parseInt(t.getAttribute("data-dir"), 10)); return; }
      if (t.hasAttribute("data-remove")) { removeItem(parseInt(t.getAttribute("data-remove"), 10)); return; }
      if (t.hasAttribute("data-unfav")) {
        var j = state.favs.indexOf(t.getAttribute("data-unfav"));
        if (j > -1) state.favs.splice(j, 1);
        saveFavs();
        return;
      }
      if (t.hasAttribute("data-cat")) {
        state.cat = t.getAttribute("data-cat");
        $$("[data-cat]").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-cat") === state.cat ? "true" : "false"); });
        renderGrid();
        return;
      }
      if (t.hasAttribute("data-cat-link")) {
        state.cat = t.getAttribute("data-cat-link");
        $$("[data-cat]").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-cat") === state.cat ? "true" : "false"); });
        renderGrid();
        return;
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeAll();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openModal("search-modal"); }
    });

    var ov = $("#overlay");
    if (ov) ov.addEventListener("click", closeAll);

    var si = $("#search-input");
    if (si) si.addEventListener("input", function () { renderSearch(si.value); });
  }

  /* ------------------------------- الرئيسية ---------------------------- */
  function bindStatic() {
    $$("[data-bind]").forEach(function (el) {
      var v = cfg(el.getAttribute("data-bind"));
      if (v != null) el.textContent = v;
    });
    $$("[data-img]").forEach(function (el) {
      var v = cfg(el.getAttribute("data-img"));
      if (v) el.src = v;
    });
  }

  function initHome() {
    bindStatic();
    var usps = $("#usps");
    if (usps) {
      usps.innerHTML = (S.usps || []).map(function (u) {
        return '<div class="usp">' + icon(u.icon) + "<div><b>" + esc(u.title) + "</b><span>" + esc(u.text) + "</span></div></div>";
      }).join("");
    }
    var stats = $("#fabric-stats");
    if (stats) {
      stats.innerHTML = (S.fabric.stats || []).map(function (s) {
        return "<div><dt>" + esc(s.value) + "</dt><dd>" + esc(s.label) + "</dd></div>";
      }).join("");
    }
    var wa = $("#help-wa");
    if (wa) wa.href = "https://wa.me/" + S.contact.whatsapp + "?text=" + encodeURIComponent("مرحبًا " + S.brand.name + "، محتاج مساعدة");
    renderChips(["#cat-chips"]);
    renderGrid();

    var q = $("#toolbar-search");
    if (q) {
      q.addEventListener("input", function () {
        state.q = q.value;
        renderGrid();
      });
    }
    var sort = $("#sort-select");
    if (sort) {
      sort.addEventListener("change", function () {
        state.sort = sort.value;
        renderGrid();
      });
    }
  }

  /* ------------------------------- صفحة المنتج ------------------------- */
  function initProduct() {
    var params = new URLSearchParams(location.search);
    var id = params.get("id");
    var p = productById(id);
    var root = $("#product-root");
    if (!root) return;

    if (!p) {
      root.innerHTML = '<div class="cart-empty" style="grid-column:1/-1"><p>القطعة دي مش موجودة أو اتنقلت.</p><a class="btn btn--primary" href="index.html#shop">ارجع للمتجر</a></div>';
      return;
    }

    document.title = p.name + " — " + S.brand.name;
    var chosen = { size: "", color: p.colors && p.colors.length ? p.colors[0].name : "" };
    var main = p.images[0];

    root.innerHTML = '' +
      '<nav class="crumbs"><a href="index.html">الرئيسية</a><span>/</span>' +
        '<a href="index.html#shop" data-cat-link="' + esc(p.category) + '">' + esc(catName(p.category)) + "</a><span>/</span>" +
        "<span style=\"opacity:1;color:var(--ink)\">" + esc(p.name) + "</span></nav>" +
      '<div class="gallery">' +
        '<div class="gallery__main"><img id="gallery-main" src="' + esc(main) + '" alt="' + esc(p.name) + '" width="900" height="1125"></div>' +
        (p.images.length > 1
          ? '<div class="gallery__thumbs">' + p.images.map(function (src, i) {
              return '<button type="button" data-thumb="' + esc(src) + '" aria-current="' + (i === 0) + '"><img src="' + esc(src) + '" alt=""></button>';
            }).join("") + "</div>"
          : "") +
      "</div>" +
      '<div class="pinfo">' +
        '<p class="pinfo__cat">' + esc(catName(p.category)) + "</p>" +
        "<h1>" + esc(p.name) + "</h1>" +
        '<p class="pinfo__price price' + (p.oldPrice ? " price--sale" : "") + '">' + money(p.price) +
          (p.oldPrice ? '<span class="price--old">' + money(p.oldPrice) + "</span>" : "") + "</p>" +
        '<p class="pinfo__short">' + esc(p.short) + "</p>" +

        (p.colors && p.colors.length
          ? '<div class="opt"><div class="opt__label"><span>اللون: <b id="color-name">' + esc(p.colors[0].name) + "</b></span></div>" +
            '<div class="swatches">' + p.colors.map(function (c, i) {
              return '<button type="button" class="swatch" data-color="' + esc(c.name) + '" aria-pressed="' + (i === 0) + '" aria-label="' + esc(c.name) + '" style="background:' + esc(c.hex) + '"></button>';
            }).join("") + "</div></div>"
          : "") +

        (p.sizes && p.sizes.length
          ? '<div class="opt"><div class="opt__label"><span>المقاس</span>' +
            '<button type="button" class="link-btn" data-open="size">دليل المقاسات</button></div>' +
            '<div class="sizes">' + p.sizes.map(function (s) {
              return '<button type="button" class="size" data-size="' + esc(s) + '" aria-pressed="false">' + esc(s) + "</button>";
            }).join("") + "</div></div>"
          : "") +

        '<div class="buy">' +
          '<div class="buy__row">' +
            '<div class="qty"><button type="button" data-pqty="1" aria-label="زيادة">' + icon("plus", "icon--sm") + "</button>" +
              '<span id="pqty">1</span><button type="button" data-pqty="-1" aria-label="تقليل">' + icon("minus", "icon--sm") + "</button></div>" +
            '<button type="button" class="btn btn--primary btn--wide" id="add-btn">أضف للسلة</button>' +
          "</div>" +
          '<a class="btn btn--ghost btn--wide" id="wa-btn" target="_blank" rel="noopener">' + icon("whatsapp", "icon--sm") + " اطلب على واتساب</a>" +
        "</div>" +

        '<div class="accordion">' +
          "<details open><summary>الوصف</summary><div class=\"accordion__body\"><p>" + esc(p.description) + "</p></div></details>" +
          "<details><summary>التفاصيل والخامة</summary><div class=\"accordion__body\"><ul>" +
            (p.details || []).map(function (d) { return "<li>" + esc(d) + "</li>"; }).join("") + "</ul></div></details>" +
          "<details><summary>العناية بالقطعة</summary><div class=\"accordion__body\"><p>" + esc(p.care || "") + "</p></div></details>" +
          "<details><summary>الشحن والاسترجاع</summary><div class=\"accordion__body\"><p>" + esc(S.delivery.note) + "</p><p style=\"margin-top:8px\">" + esc(S.delivery.returns) + "</p></div></details>" +
        "</div>" +
      "</div>";

    // thumbs
    $$("[data-thumb]").forEach(function (b) {
      b.addEventListener("click", function () {
        $("#gallery-main").src = b.getAttribute("data-thumb");
        $$("[data-thumb]").forEach(function (x) { x.setAttribute("aria-current", "false"); });
        b.setAttribute("aria-current", "true");
      });
    });
    // colour
    $$("[data-color]").forEach(function (b) {
      b.addEventListener("click", function () {
        chosen.color = b.getAttribute("data-color");
        $("#color-name").textContent = chosen.color;
        $$("[data-color]").forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
        b.setAttribute("aria-pressed", "true");
      });
    });
    // size
    $$("[data-size]").forEach(function (b) {
      b.addEventListener("click", function () {
        chosen.size = b.getAttribute("data-size");
        $$("[data-size]").forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
        b.setAttribute("aria-pressed", "true");
      });
    });
    // qty
    var qtyEl = $("#pqty");
    var qty = 1;
    $$("[data-pqty]").forEach(function (b) {
      b.addEventListener("click", function () {
        qty = Math.max(1, Math.min(20, qty + parseInt(b.getAttribute("data-pqty"), 10)));
        qtyEl.textContent = qty;
      });
    });
    // add
    $("#add-btn").addEventListener("click", function () {
      if (p.sizes && p.sizes.length > 1 && !chosen.size) {
        toast("اختار المقاس الأول");
        var sizesBox = $(".sizes");
        if (sizesBox) sizesBox.scrollIntoView({ block: "center", behavior: "smooth" });
        return;
      }
      addToCart(p.id, chosen.size, chosen.color, qty);
      openDrawer("cart");
    });
    // whatsapp
    function waHref() {
      var lines = ["مرحبًا " + S.brand.name + "، عايز أطلب:", p.name + " — " + money(p.price), "الكمية: " + qty];
      if (chosen.size) lines.push("المقاس: " + chosen.size);
      if (chosen.color) lines.push("اللون: " + chosen.color);
      return "https://wa.me/" + S.contact.whatsapp + "?text=" + encodeURIComponent(lines.join("\n"));
    }
    $("#wa-btn").href = waHref();

    // related
    var rel = (S.products || []).filter(function (x) { return x.id !== p.id && x.category === p.category; });
    if (rel.length < 3) rel = rel.concat((S.products || []).filter(function (x) { return x.id !== p.id && x.category !== p.category; }));
    rel = rel.slice(0, 4);
    var relBox = $("#related");
    if (relBox) {
      relBox.innerHTML = rel.map(cardHTML).join("");
    }

    // sticky bar
    var bar = $("#sticky-buy");
    if (bar) {
      bar.innerHTML = '<div class="sticky-buy__info"><b>' + esc(p.name) + '</b><span class="price">' + money(p.price) + "</span></div>" +
        '<button type="button" class="btn btn--primary btn--sm" id="sticky-add">أضف للسلة</button>';
      $("#sticky-add").addEventListener("click", function () {
        if (p.sizes && p.sizes.length > 1 && !chosen.size) { toast("اختار المقاس الأول"); $(".sizes").scrollIntoView({ block: "center", behavior: "smooth" }); return; }
        addToCart(p.id, chosen.size, chosen.color, qty);
        openDrawer("cart");
      });
      var buy = $(".buy");
      if (buy) {
        var syncBar = function () {
          bar.classList.toggle("is-visible", buy.getBoundingClientRect().bottom < 40);
        };
        window.addEventListener("scroll", syncBar, { passive: true });
        window.addEventListener("resize", syncBar);
        syncBar();
      }
    }
  }

  /* ------------------------------- إتمام الطلب ------------------------- */
  function buildOrderText(order) {
    var lines = [];
    lines.push("طلب جديد من " + S.brand.name);
    lines.push("");
    lines.push("الاسم: " + order.name);
    lines.push("الموبايل: " + order.phone);
    lines.push("المحافظة: " + order.city);
    lines.push("العنوان: " + order.address);
    if (order.notes) lines.push("ملاحظات: " + order.notes);
    lines.push("");
    lines.push("القطع:");
    state.cart.forEach(function (it) {
      var p = productById(it.id);
      if (!p) return;
      var meta = [it.size ? sizeLabel(it.size) : "", it.color || ""].filter(Boolean).join(" / ");
      lines.push("• " + p.name + (meta ? " — " + meta : "") + " × " + it.qty + " = " + money(p.price * it.qty));
    });
    lines.push("");
    var sub = cartSubtotal();
    var ship = shippingFor(sub);
    lines.push("المجموع: " + money(sub));
    lines.push("الشحن: " + (ship === 0 ? "مجاني" : money(ship)));
    lines.push("الإجمالي: " + money(sub + ship));
    lines.push("طريقة الدفع: " + order.payment);
    return lines.join("\n");
  }

  function initCheckout() {
    var form = $("#checkout-form");
    if (!form) return;

    if (!state.cart.length) {
      $("#checkout-wrap").innerHTML = '<div class="panel done" style="grid-column:1/-1">' +
        '<div class="done__mark">' + icon("bag") + "</div>" +
        "<h2>السلة فاضية</h2>" +
        "<p>اختار قطعة الأول، وبعدين نكمّل الأوردر.</p>" +
        '<div class="done__actions"><a class="btn btn--primary" href="index.html#shop">اتفرج على القطع</a></div>' +
        "</div>";
      return;
    }

    var citySelect = $("#city");
    if (citySelect) {
      citySelect.innerHTML = '<option value="">اختار المحافظة</option>' + (S.cities || []).map(function (c) {
        return '<option value="' + esc(c) + '">' + esc(c) + "</option>";
      }).join("");
    }
    var payBox = $("#pay-methods");
    if (payBox) {
      payBox.innerHTML = (S.order.paymentMethods || []).map(function (m, i) {
        return '<label><input type="radio" name="payment" value="' + esc(m.name) + '"' + (i === 0 ? " checked" : "") + ">" +
          "<span><b>" + esc(m.name) + "</b><span>" + esc(m.note) + "</span></span></label>";
      }).join("");
    }

    function renderSummary() {
      var box = $("#summary-items");
      var lines = $("#summary-lines");
      if (!box || !lines) return;
      if (!state.cart.length) {
        box.innerHTML = '<p class="note">السلة فاضية.</p>';
        lines.innerHTML = "";
        return;
      }
      box.innerHTML = state.cart.map(function (it) {
        var p = productById(it.id);
        if (!p) return "";
        var meta = [it.size ? sizeLabel(it.size) : "", it.color || ""].filter(Boolean).join(" · ");
        return '<div class="summary__item"><img src="' + esc(p.images[0]) + '" alt="">' +
          "<div>" + esc(p.name) + "<small>" + esc(meta) + " · ×" + it.qty + "</small></div>" +
          '<span class="price">' + money(p.price * it.qty) + "</span></div>";
      }).join("");
      var sub = cartSubtotal();
      var ship = shippingFor(sub);
      lines.innerHTML = '<div class="summary__line"><span>المجموع</span><span class="price">' + money(sub) + "</span></div>" +
        '<div class="summary__line"><span>الشحن</span><span class="price">' + (ship === 0 ? "مجاني" : money(ship)) + "</span></div>" +
        '<div class="summary__line summary__line--total"><span>الإجمالي</span><span class="price">' + money(sub + ship) + "</span></div>";
    }
    renderSummary();

    var trust = $("#summary-trust");
    if (trust) {
      trust.innerHTML = '<p>' + icon("truck", "icon--sm") + esc(S.delivery.note) + "</p>" +
        '<p>' + icon("swap", "icon--sm") + esc(S.delivery.returns) + "</p>";
    }

    function setError(field, on) {
      var wrap = field.closest(".field");
      if (wrap) wrap.classList.toggle("field--error", on);
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!state.cart.length) { toast("السلة فاضية"); return; }

      var name = $("#name"), phone = $("#phone"), city = $("#city"), address = $("#address"), notes = $("#notes");
      var ok = true;
      if (!name.value.trim() || name.value.trim().length < 3) { setError(name, true); ok = false; } else setError(name, false);
      if (!/^01[0-9]{9}$/.test(phone.value.replace(/\s|-/g, ""))) { setError(phone, true); ok = false; } else setError(phone, false);
      if (!city.value) { setError(city, true); ok = false; } else setError(city, false);
      if (!address.value.trim() || address.value.trim().length < 8) { setError(address, true); ok = false; } else setError(address, false);
      if (!ok) { toast("راجع البيانات الناقصة"); return; }

      var paymentEl = form.querySelector('input[name="payment"]:checked');
      var order = {
        name: name.value.trim(),
        phone: phone.value.trim(),
        city: city.value,
        address: address.value.trim(),
        notes: notes.value.trim(),
        payment: paymentEl ? paymentEl.value : ""
      };
      var text = buildOrderText(order);
      var wa = "https://wa.me/" + S.contact.whatsapp + "?text=" + encodeURIComponent(text);

      // لو فيه endpoint اختياري (فورمسبري) بنبعت عليه كمان
      if (S.order.endpoint) {
        try {
          fetch(S.order.endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({ order: order, items: state.cart, text: text })
          }).catch(function () {});
        } catch (err) {}
      }

      var win = window.open(wa, "_blank");
      state.cart = [];
      storage.set("cart", state.cart);
      renderCounts();
      renderCart();

      $("#checkout-wrap").innerHTML = '' +
        '<div class="panel done">' +
          '<div class="done__mark">' + icon("check") + "</div>" +
          "<h2>تم تجهيز الأوردر</h2>" +
          "<p>" + esc(S.order.successNote) + "</p>" +
          '<div class="done__actions">' +
            '<a class="btn btn--primary" href="' + wa + '" target="_blank" rel="noopener">افتح واتساب وابعت الأوردر</a>' +
            '<button type="button" class="btn btn--ghost btn--sm" id="copy-order">انسخ تفاصيل الأوردر</button>' +
            '<a class="btn btn--ghost btn--sm" href="index.html#shop">كمّل تسوق</a>' +
          "</div>" +
          '<pre class="order-text" id="order-text">' + esc(text) + "</pre>" +
        "</div>";
      var copyBtn = $("#copy-order");
      if (copyBtn) {
        copyBtn.addEventListener("click", function () {
          var t = $("#order-text").textContent;
          if (navigator.clipboard) {
            navigator.clipboard.writeText(t).then(function () { toast("اتنسخ"); }, function () { toast("مش قادر أنسخ، علّم على النص وانسخه"); });
          } else { toast("علّم على النص وانسخه"); }
        });
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (!win) toast("المتصفح منع فتح واتساب — اضغط الزرار اللي تحت");
    });
  }

  /* ------------------------------- التشغيل ----------------------------- */
  function boot() {
    renderHeader();
    renderFooter();
    renderChrome();
    bindStatic();
    bindGlobal();
    applyTheme();
    renderCounts();
    renderCart();
    renderFavs();
    initScroll();

    var page = document.body.getAttribute("data-page");
    if (page === "home") initHome();
    else if (page === "product") initProduct();
    else if (page === "checkout") initCheckout();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
