const STORES = {
  shopee: { label: "Shopee", emoji: "🧡", prep: "na" },
  mercadolivre: { label: "Mercado Livre", emoji: "💛", prep: "no" },
  amazon: { label: "Amazon", emoji: "📦", prep: "na" },
  tiktok: { label: "TikTok Shop", emoji: "🎵", prep: "no" },
  aliexpress: { label: "AliExpress", emoji: "🌐", prep: "no" },
  magalu: { label: "Magalu", emoji: "💙", prep: "na" },
};
const PLATFORMS = {
  tiktok: { label: "TikTok", icon: "♪" },
  instagram: { label: "Instagram", icon: "◎" },
  youtube: { label: "YouTube", icon: "▶" },
};
const TABS = ["todos", "indicacoes", "recomendacoes", "testes", "videos"];

const state = {
  products: [], videos: [],
  tab: "todos", search: "", store: "all", category: "all", platform: "all",
};
const $ = (id) => document.getElementById(id);
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const normalize = (s) => (s || "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const codesOf = (p) => [].concat(p.video ?? []).map(String);
const inList = (p, list) => (p.lists || []).includes(list);

function timeAgo(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 3600) return `há ${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  if (s < 86400 * 30) return `há ${Math.round(s / 86400)} dia${s < 86400 * 1.5 ? "" : "s"}`;
  return new Date(iso).toLocaleDateString("pt-BR");
}

// Dados que o contagem.js usa para saber qual produto e qual loja foram clicados.
function marcarLink(a, p, offer, area = state.tab) {
  Object.assign(a.dataset, { produto: p.id || "", nome: p.title || "", loja: offer.store || "", preco: offer.price || "", area });
}

// ------------------------------------------------------------------ chips
function renderChips(container, options, key) {
  container.innerHTML = "";
  container.hidden = options.length <= 2;
  for (const [value, label] of options) {
    const b = el("button", "chip", label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(state[key] === value));
    b.addEventListener("click", () => { state[key] = value; renderChips(container, options, key); render(); });
    container.appendChild(b);
  }
}

function setupFilters() {
  const chips = $("filters");
  chips.innerHTML = "";
  if (state.tab === "videos") {
    const used = [...new Set(state.videos.map((v) => v.platform))];
    const box = el("div", "chips");
    renderChips(box, [["all", "Todos"], ...used.map((p) => [p, PLATFORMS[p]?.label || p])], "platform");
    chips.appendChild(box);
    return;
  }
  const pool = productsForTab();
  const stores = [...new Set(pool.map((p) => p.store))];
  const cats = [...new Set(pool.map((p) => p.category).filter(Boolean))].sort();
  const a = el("div", "chips"), b = el("div", "chips");
  renderChips(a, [["all", "Todas as lojas"], ...stores.map((s) => [s, STORES[s]?.label || s])], "store");
  renderChips(b, [["all", "Tudo"], ...cats.map((c) => [c, c])], "category");
  chips.append(a, b);
}

// ------------------------------------------------------------------ tabs
function setTab(tab, { keepSearch = false } = {}) {
  if (!TABS.includes(tab)) tab = "todos";
  state.tab = tab;
  state.store = state.category = state.platform = "all";
  if (!keepSearch) { state.search = ""; $("search").value = ""; }
  document.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
  // No celular as abas rolam de lado: deixa a aba atual visível.
  const tabs = $("tabs"), cur = tabs.querySelector(`[data-tab="${tab}"]`);
  tabs.scrollLeft = cur.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - cur.offsetWidth) / 2;
  $("search").placeholder = tab === "videos" ? "Buscar vídeo…" : "Buscar produto ou nº do vídeo…";
  const intro = {
    todos: "",
    indicacoes: "Publicidade: o que eu indico nos vídeos do canal Delonge na Área. Os links são de afiliado: se você comprar por eles, eu ganho uma comissão.",
    recomendacoes: "Os produtos que eu uso no dia a dia e indico de olhos fechados.",
    testes: "Produtos que eu testei em vídeo. Toque em ▶ para ver o teste.",
    videos: "Toque em um vídeo para assistir. Os que têm 🛍️ levam direto para o produto.",
  }[tab];
  $("intro").textContent = intro;
  if (location.hash.slice(1) !== tab) history.replaceState(null, "", tab === "todos" ? location.pathname + location.search : `#${tab}`);
  setupFilters();
  render();
}

function productsForTab() {
  // Sem preço = fora do site; volta sozinho quando o robô encontrar preço.
  const active = state.products.filter((p) => p.active !== false && typeof p.price === "number" && p.price > 0);
  if (state.tab === "recomendacoes") return active.filter((p) => inList(p, "recomendacoes"));
  // Mais recente primeiro, pela data da indicação.
  if (state.tab === "indicacoes") return active.filter((p) => inList(p, "indicacoes"))
    .sort((a, b) => (b.indicacao?.date || "").localeCompare(a.indicacao?.date || ""));
  if (state.tab === "testes") return active.filter((p) => inList(p, "testes"));
  return active;
}

// ------------------------------------------------------------------ produtos
function videoFor(p) {
  if (p.testVideo) return { url: p.testVideo };
  const codes = codesOf(p);
  const keys = (p.videoMatch || []).map(normalize);
  return state.videos.find((v) =>
    (v.codes || []).some((c) => codes.includes(c)) || keys.some((k) => normalize(v.caption).includes(k))) || null;
}

function productCard(p, destaque = false) {
  const ind = state.tab === "indicacoes" ? p.indicacao || {} : null;
  // Lojas com preço, da mais barata para a mais cara (uma por loja).
  const offers = offersOf(p);
  const best = offers[0] || { store: p.store, url: p.url, price: p.price, oldPrice: p.oldPrice };
  const bestLabel = STORES[best.store]?.label || best.store;
  const store = STORES[best.store] || { label: best.store, emoji: "🛍️" };
  const card = el("article", "card");

  const link = el("a", "card-link");
  link.href = best.url;
  link.target = "_blank";
  link.rel = "noopener sponsored";
  marcarLink(link, p, best);

  const thumb = el("div", "thumb");
  // Foto original da loja (p.photo, preenchida pelo robô); se falhar, usa a imagem cadastrada.
  thumb.appendChild(img(p.photo || p.image, p.title, store.emoji, p.photo ? p.image : null));
  thumb.appendChild(el("span", `badge ${best.store}`, store.label));
  if (best.price && best.oldPrice > best.price) {
    thumb.appendChild(el("span", "discount", `-${Math.round((1 - best.price / best.oldPrice) * 100)}%`));
  }
  if (codesOf(p).length) thumb.appendChild(el("span", "video-tag", `Nº ${codesOf(p).join(", ")}`));
  if (p.score) thumb.appendChild(el("span", "score", `★ ${String(p.score).replace(".", ",")}`));

  const info = el("div", "info");
  if (destaque) info.appendChild(el("span", "pill recomendado", "★ Indicação mais recente"));
  else if (inList(p, "testes")) info.appendChild(el("span", "pill testado", "✔ Testado em vídeo"));
  else if (inList(p, "recomendacoes")) info.appendChild(el("span", "pill recomendado", "★ Recomendo"));
  info.appendChild(el("h2", "title", p.title));
  if (ind) {
    if (ind.note) info.appendChild(el("p", "note full", `“${ind.note}”`));
    if (ind.para) info.appendChild(el("p", "note full", `Pra quem serve: ${ind.para}`));
    if (ind.naoServe) info.appendChild(el("p", "note full", `Não serve pra: ${ind.naoServe}`));
  } else if (p.note) info.appendChild(el("p", "note", `“${p.note}”`));

  const prices = el("div", "prices");
  if (typeof best.price === "number" && best.price > 0) {
    prices.appendChild(el("span", "price", brl.format(best.price)));
    if (offers.length > 1) prices.appendChild(el("span", "best-tag", "menor preço"));
    if (best.oldPrice > best.price) prices.appendChild(el("span", "old", brl.format(best.oldPrice)));
  } else prices.appendChild(el("span", "no-price", "Ver preço na loja"));
  info.appendChild(prices);

  link.append(thumb, info);
  card.appendChild(link);

  const actions = el("div", "actions");
  const cta = el("a", "cta", `Comprar ${STORES[best.store]?.prep || "na"} ${bestLabel}`);
  cta.href = best.url; cta.target = "_blank"; cta.rel = "noopener sponsored";
  marcarLink(cta, p, best);
  actions.appendChild(cta);
  const v = ind?.video ? { url: ind.video } : videoFor(p);
  if (v) {
    const w = el("a", "watch", "▶");
    w.href = v.url; w.target = "_blank"; w.rel = "noopener";
    w.title = w.ariaLabel = "Ver vídeo do produto";
    actions.appendChild(w);
  }
  card.appendChild(actions);

  // Outras lojas, em ordem de preço (mais barata primeiro).
  const others = offers.slice(1);
  if (others.length) {
    const row = el("div", "others");
    row.appendChild(el("span", null, "Outras lojas: "));
    others.forEach((l) => {
      const o = el("a", "other", `${STORES[l.store]?.label || l.store} ${brl.format(l.price)}`);
      o.href = l.url; o.target = "_blank"; o.rel = "noopener sponsored";
      marcarLink(o, p, l);
      row.appendChild(o);
    });
    card.appendChild(row);
  }
  return card;
}

function offersOf(p) {
  const links = p.links?.length ? p.links : [p];
  const byStore = new Map();
  for (const l of links) {
    if (l.available === false || !(l.price > 0) || !l.url) continue;
    const cur = byStore.get(l.store);
    if (!cur || l.price < cur.price) byStore.set(l.store, l);
  }
  return [...byStore.values()].sort((a, b) => a.price - b.price);
}

function img(src, alt, emoji, fallback) {
  if (!src) return el("div", "placeholder", emoji);
  const i = el("img");
  i.src = src; i.alt = alt; i.loading = "lazy"; i.decoding = "async"; i.referrerPolicy = "no-referrer";
  i.onerror = () => {
    if (fallback && i.src !== fallback) { i.src = fallback; fallback = null; return; }
    i.replaceWith(el("div", "placeholder", emoji));
  };
  return i;
}

// ------------------------------------------------------------------ vídeos
// Grade estilo perfil do Instagram: toque abre o feed vertical (Reels).
function videoCard(v, list, index) {
  const plat = PLATFORMS[v.platform] || { label: v.platform, icon: "▶" };
  const card = el("button", "vtile");
  card.type = "button";
  card.setAttribute("aria-label", `Assistir: ${v.caption || plat.label}`);
  card.appendChild(img(v.thumb, v.caption, plat.icon));
  card.appendChild(el("span", `pbadge ${v.platform}`, plat.icon));
  if (productsForVideo(v).length) card.appendChild(el("span", "vshop", "🛍️"));
  card.appendChild(el("span", "vdate", timeAgo(v.date)));
  card.addEventListener("click", () => openReels(list, index));
  return card;
}

// Liga vídeo -> produto pelo número na legenda ("produto 12") ou por palavras-chave do produto (videoMatch).
function productsForVideo(v) {
  const codes = (v.codes || []).map(String);
  const cap = normalize(v.caption);
  return state.products.filter((p) => p.active !== false && p.price > 0 && (
    codesOf(p).some((c) => codes.includes(c)) ||
    (p.videoMatch || []).some((k) => cap.includes(normalize(k)))));
}

function embedUrl(v) {
  const u = v.url || "";
  if (v.platform === "youtube") {
    const id = (u.match(/(?:shorts\/|v=|youtu\.be\/|embed\/)([\w-]{11})/) || [])[1] || String(v.id).replace(/^yt-/, "");
    return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${id}&rel=0&modestbranding=1`;
  }
  if (v.platform === "tiktok") {
    const id = (u.match(/video\/(\d+)/) || [])[1];
    return id ? `https://www.tiktok.com/player/v1/${id}?autoplay=1&loop=1&music_info=0&description=0&rel=0` : null;
  }
  if (v.platform === "instagram") {
    const code = (u.match(/\/(?:reel|reels|p)\/([\w-]+)/) || [])[1];
    return code ? `https://www.instagram.com/reel/${code}/embed/` : null;
  }
  return null;
}

function reelSlide(v) {
  const slide = el("section", "reel");
  slide.dataset.id = v.id;
  const frame = el("div", "reel-frame");
  const poster = img(v.thumb, v.caption, "▶");
  poster.classList?.add("reel-poster");
  frame.appendChild(poster);
  slide.appendChild(frame);

  const plat = PLATFORMS[v.platform] || { label: v.platform, icon: "▶" };
  const meta = el("div", "reel-meta");
  meta.appendChild(el("span", `pbadge ${v.platform}`, `${plat.icon} ${plat.label}`));
  const cap = (v.caption || "").replace(/#\S+/g, "").trim();
  if (cap) meta.appendChild(el("p", "reel-cap", cap));
  const open = el("a", "reel-open", `Abrir no ${plat.label} ↗`);
  open.href = v.url; open.target = "_blank"; open.rel = "noopener";
  meta.appendChild(open);
  slide.appendChild(meta);

  // "Jump" para o produto: vai direto para a loja com o menor preço.
  const prods = productsForVideo(v);
  if (prods.length) {
    const p = prods[0];
    const best = offersOf(p)[0] || { store: p.store, url: p.url, price: p.price };
    const st = STORES[best.store] || { label: best.store, prep: "na" };
    const bar = el("a", "reel-product");
    bar.href = best.url; bar.target = "_blank"; bar.rel = "noopener sponsored";
    marcarLink(bar, p, best, "videos");
    bar.appendChild(img(p.photo || p.image, p.title, "🛍️", p.photo ? p.image : null));
    const info = el("div", "rp-info");
    info.appendChild(el("span", "rp-title", p.title));
    info.appendChild(el("span", "rp-price", `${brl.format(best.price)} ${st.prep} ${st.label}`));
    bar.appendChild(info);
    bar.appendChild(el("span", "rp-cta", "Comprar"));
    slide.appendChild(bar);
    if (prods.length > 1) {
      const more = el("button", "rp-more", `+${prods.length - 1} produto${prods.length > 2 ? "s" : ""} neste vídeo`);
      more.type = "button";
      more.addEventListener("click", () => {
        closeReels();
        state.search = (v.codes || []).join(" ");
        $("search").value = state.search;
        setTab("todos", { keepSearch: true });
      });
      slide.appendChild(more);
    }
  }
  return slide;
}

let reelsObserver = null;
function openReels(list, index = 0) {
  closeReels(true);
  const box = el("div", "reels");
  box.id = "reels";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Vídeos");
  const close = el("button", "reels-close", "✕");
  close.type = "button"; close.ariaLabel = "Fechar";
  close.addEventListener("click", () => closeReels());
  const feed = el("div", "reels-feed");
  list.forEach((v) => feed.appendChild(reelSlide(v)));
  box.append(close, feed);
  document.body.appendChild(box);
  document.body.classList.add("no-scroll");

  const activate = (slide) => {
    feed.querySelectorAll(".reel iframe").forEach((f) => { if (f.closest(".reel") !== slide) f.remove(); });
    const v = list.find((x) => String(x.id) === slide.dataset.id);
    const frame = slide.querySelector(".reel-frame");
    if (v && !frame.querySelector("iframe")) {
      const src = embedUrl(v);
      if (src) {
        const f = el("iframe");
        f.src = src;
        f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
        f.allowFullscreen = true;
        f.title = v.caption || "Vídeo";
        frame.appendChild(f);
      }
    }
    history.replaceState(null, "", `#videos/${slide.dataset.id}`);
  };
  reelsObserver = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) activate(e.target); });
  }, { root: feed, threshold: 0.6 });
  feed.querySelectorAll(".reel").forEach((s) => reelsObserver.observe(s));
  const start = feed.children[index];
  if (start) start.scrollIntoView({ block: "start" });
  document.addEventListener("keydown", reelsKeys);
}

function reelsKeys(e) {
  const feed = document.querySelector(".reels-feed");
  if (!feed) return;
  if (e.key === "Escape") closeReels();
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    feed.scrollBy({ top: (e.key === "ArrowDown" ? 1 : -1) * feed.clientHeight, behavior: "smooth" });
  }
}

function closeReels(silent) {
  const box = $("reels");
  if (!box) return;
  reelsObserver?.disconnect();
  box.remove();
  document.body.classList.remove("no-scroll");
  document.removeEventListener("keydown", reelsKeys);
  if (!silent) history.replaceState(null, "", "#videos");
}

// ------------------------------------------------------------------ render
function matchProduct(p, q) {
  if (!q) return true;
  const terms = q.split(/\s+/).filter(Boolean);
  if (terms.every((t) => /^\d+$/.test(t))) return terms.some((t) => codesOf(p).includes(String(Number(t))));
  const hay = normalize(`${p.title} ${p.category} ${(p.tags || []).join(" ")}`);
  return hay.includes(q);
}

function render() {
  const grid = $("grid");
  grid.innerHTML = "";
  const q = normalize(state.search.trim());

  if (state.tab === "videos") {
    grid.className = "grid vgrid";
    const list = state.videos.filter((v) =>
      (state.platform === "all" || v.platform === state.platform) &&
      (!q || normalize(v.caption).includes(q) || (v.codes || []).includes(q)));
    list.forEach((v, i) => grid.appendChild(videoCard(v, list, i)));
    $("status").textContent = list.length ? "" : "Nenhum vídeo por aqui ainda 🎬";
    return;
  }

  grid.className = "grid";
  const list = productsForTab()
    .filter((p) =>
      (state.store === "all" || p.store === state.store) &&
      (state.category === "all" || p.category === state.category) &&
      matchProduct(p, q))
    .sort((a, b) => (state.tab === "indicacoes" ? 0 : (b.featured ? 1 : 0) - (a.featured ? 1 : 0)));
  const recente = state.tab === "indicacoes" ? productsForTab()[0] : null;
  list.forEach((p) => grid.appendChild(productCard(p, p === recente)));
  $("status").textContent = list.length ? "" : "Nenhum produto encontrado 😕";
}

// ------------------------------------------------------------------ init
async function getJSON(url, fallback) {
  try {
    const r = await fetch(`${url}?v=${Date.now()}`, { cache: "no-store" });
    return r.ok ? await r.json() : fallback;
  } catch { return fallback; }
}

async function init() {
  $("year").textContent = new Date().getFullYear();
  const [data, vids] = await Promise.all([
    getJSON("data/products.json", null),
    getJSON("data/videos.json", { videos: [] }),
  ]);
  if (!data) { $("status").textContent = "Não foi possível carregar os produtos."; return; }

  window.Contagem?.iniciar(data.analytics?.ga4_id);
  const social = data.social || {};
  for (const net of ["tiktok", "instagram", "youtube", "whatsapp"]) {
    const a = $(`link-${net}`);
    if (social[net]) a.href = social[net]; else a.remove();
  }
  state.products = data.products || [];
  state.videos = (vids.videos || []).sort((a, b) => new Date(b.date) - new Date(a.date));

  if (data.updatedAt) $("updated").textContent = `Preços atualizados em ${new Date(data.updatedAt).toLocaleString("pt-BR")}`;

  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { setTab(t.dataset.tab); window.Contagem?.evento("abrir_aba", { aba: t.dataset.tab }); }));
  window.addEventListener("hashchange", () => { if (!location.hash.startsWith("#videos/")) { closeReels(true); setTab(location.hash.slice(1)); } });

  let timer;
  $("search").addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.search = e.target.value; render(); }, 120);
  });

  const q = new URLSearchParams(location.search).get("q");
  if (q) { state.search = q; $("search").value = q; }
  // Link direto para um vídeo: …/#videos/ID abre o feed nele.
  const deep = location.hash.match(/^#videos\/(.+)$/);
  setTab(deep ? "videos" : location.hash.slice(1) || "todos", { keepSearch: !!q });
  if (deep) {
    const i = state.videos.findIndex((v) => String(v.id) === decodeURIComponent(deep[1]));
    if (i >= 0) openReels(state.videos, i);
  }
}

init();
