// Contagem de visitas e cliques com o Google Analytics (GA4).
// O Google só é carregado DEPOIS que a pessoa aceita no aviso de cookies.
// O código do GA4 fica em data/products.json, no campo analytics.ga4_id.
window.Contagem = (() => {
  const CHAVE = "delonge-cookies"; // "sim" ou "nao"
  let id = null, ligado = false;

  const ler = () => { try { return localStorage.getItem(CHAVE); } catch { return null; } };
  const gravar = (v) => { try { localStorage.setItem(CHAVE, v); } catch { /* navegação privada */ } };

  function gtag() { window.dataLayer.push(arguments); }

  function ligar() {
    window[`ga-disable-${id}`] = false;
    if (ligado) return;
    ligado = true;
    window.dataLayer = window.dataLayer || [];
    // Só estatística: tudo que é de anúncio fica negado.
    gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    gtag("js", new Date());
    gtag("config", id, { allow_google_signals: false, allow_ad_personalization_signals: false });
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    document.head.appendChild(s);
  }

  function desligar() {
    window[`ga-disable-${id}`] = true;
    // Apaga os cookies do Analytics de quem tinha aceitado e mudou de ideia.
    for (const c of document.cookie.split(";")) {
      const nome = c.split("=")[0].trim();
      if (!/^_(ga|gcl_au)(_|$)/.test(nome)) continue;
      for (const dominio of ["", `; domain=${location.hostname}`, `; domain=.${location.hostname}`]) {
        document.cookie = `${nome}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${dominio}`;
      }
    }
  }

  function escolher(resposta) {
    gravar(resposta);
    document.getElementById("cookies")?.remove();
    if (resposta === "sim") ligar(); else desligar();
  }

  function mostrarAviso() {
    if (document.getElementById("cookies")) return;
    const box = document.createElement("section");
    box.id = "cookies";
    box.className = "cookies";
    box.setAttribute("aria-label", "Aviso de cookies");
    const texto = document.createElement("p");
    texto.textContent = "Posso usar cookies do Google Analytics para contar visitas e cliques nos produtos? O site funciona igual se você recusar.";
    const botoes = document.createElement("div");
    botoes.className = "cookies-botoes";
    for (const [rotulo, valor] of [["Recusar", "nao"], ["Aceitar", "sim"]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = rotulo;
      b.addEventListener("click", () => escolher(valor));
      botoes.appendChild(b);
    }
    box.append(texto, botoes);
    document.body.appendChild(box);
  }

  function evento(nome, dados) {
    if (ligado && !window[`ga-disable-${id}`]) gtag("event", nome, dados);
  }

  // Todo link de loja tem data-produto, data-nome, data-loja e data-preco (ver marcarLink no app.js).
  function aoClicar(e) {
    if (e.type === "auxclick" && e.button !== 1) return; // só o botão do meio
    const a = e.target.closest?.("a[data-loja]");
    if (!a) return;
    const { produto, nome, loja, preco, area } = a.dataset;
    evento("clique_loja", { produto: nome, produto_id: produto, loja, area });
    evento("select_item", {
      item_list_name: area,
      items: [{ item_id: produto, item_name: nome, affiliation: loja, price: Number(preco) || undefined }],
    });
  }

  function iniciar(codigo) {
    if (!/^G-[A-Z0-9]+$/.test(codigo || "")) return;
    id = codigo;
    document.addEventListener("click", aoClicar);
    document.addEventListener("auxclick", aoClicar);
    const link = document.getElementById("cookies-link");
    if (link) { link.hidden = false; link.addEventListener("click", mostrarAviso); }
    const resposta = ler();
    if (resposta === "sim") ligar();
    else if (resposta !== "nao") mostrarAviso();
  }

  return { iniciar, evento };
})();
