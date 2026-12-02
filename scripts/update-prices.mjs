#!/usr/bin/env node
/**
 * Atualiza preço, preço antigo, imagem e disponibilidade dos produtos em data/products.json
 * usando as APIs oficiais:
 *   - Shopee Affiliate Open API (GraphQL)       -> SHOPEE_APP_ID, SHOPEE_SECRET
 *   - Mercado Livre API                         -> ML_CLIENT_ID, ML_CLIENT_SECRET, ML_REFRESH_TOKEN (ou ML_ACCESS_TOKEN)
 *   - Amazon Product Advertising API 5.0        -> AMAZON_ACCESS_KEY, AMAZON_SECRET_KEY, AMAZON_PARTNER_TAG
 * Produtos com vários links: cada link é atualizado e o site mostra a loja mais barata.
 * TikTok Shop, AliExpress e Magalu não têm API pública de preços para afiliados: esses produtos são mantidos manualmente.
 *
 * Uso: node scripts/update-prices.mjs   (lojas sem credencial são simplesmente puladas)
 * Sem dependências externas – precisa de Node 18+.
 */
import { readFile, writeFile } from "node:fs/promises";
import { createHash, createHmac } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "data", "products.json");
// Remove espaços/quebras de linha coladas por engano junto com as chaves.
const env = Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));

const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (key, s) => createHmac("sha256", key).update(s, "utf8").digest();
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const round2 = (n) => Math.round(n * 100) / 100;
const log = (...a) => console.log("•", ...a);

// ---------------------------------------------------------------- Shopee
async function updateShopee(products) {
  const { SHOPEE_APP_ID: appId, SHOPEE_SECRET: secret } = env;
  const list = products.filter((p) => p.store === "shopee" && p.source?.itemId && p.source?.shopId);
  if (!list.length) return;
  if (!appId || !secret) return log("Shopee: sem credenciais, pulando", list.length, "produto(s)");

  const endpoint = env.SHOPEE_ENDPOINT || "https://open-api.affiliate.shopee.com.br/graphql";
  for (const p of list) {
    const query = `{ productOfferV2(shopId: ${Number(p.source.shopId)}, itemId: ${Number(p.source.itemId)}, limit: 1) {
      nodes { itemId productName priceMin priceMax priceDiscountRate imageUrl offerLink } } }`;
    const payload = JSON.stringify({ query });
    const ts = Math.floor(Date.now() / 1000);
    const signature = sha256(`${appId}${ts}${payload}${secret}`);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `SHA256 Credential=${appId}, Timestamp=${ts}, Signature=${signature}`,
        },
        body: payload,
      });
      const json = await res.json();
      if (json.errors) throw new Error(JSON.stringify(json.errors));
      const node = json.data?.productOfferV2?.nodes?.[0];
      if (!node) { p.available = false; log(`Shopee ${p.id}: não encontrado`); continue; }
      const price = Number(node.priceMin);
      const rate = Number(node.priceDiscountRate) || 0;
      p.price = round2(price);
      p.oldPrice = rate > 0 && rate < 100 ? round2(price / (1 - rate / 100)) : null;
      if (node.imageUrl) p.photo = node.imageUrl; // foto original do produto na loja
      if (!p.url && node.offerLink) p.url = node.offerLink; // nunca sobrescreve seu link
      p.available = true;
      log(`Shopee ${p.id}: R$ ${p.price}`);
    } catch (e) {
      log(`Shopee ${p.id}: erro ->`, e.message);
    }
  }
}

// ---------------------------------------------------------------- Mercado Livre
async function mlToken() {
  if (env.ML_ACCESS_TOKEN) return env.ML_ACCESS_TOKEN;
  const { ML_CLIENT_ID: id, ML_CLIENT_SECRET: secret, ML_REFRESH_TOKEN: refresh } = env;
  if (!id || !secret || !refresh) return null;
  const res = await fetch("https://api.mercadolibre.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: id, client_secret: secret, refresh_token: refresh }),
  });
  const json = await res.json();
  if (!json.access_token) throw new Error("token ML: " + JSON.stringify(json));
  // O Mercado Livre troca o refresh_token a cada uso. O workflow salva o novo como secret.
  if (json.refresh_token && env.ML_NEW_REFRESH_TOKEN_FILE) {
    await writeFile(env.ML_NEW_REFRESH_TOKEN_FILE, json.refresh_token);
  }
  return json.access_token;
}

async function updateMercadoLivre(products) {
  const list = products.filter((p) => p.store === "mercadolivre" && p.source?.itemId);
  if (!list.length) return;
  let token;
  try { token = await mlToken(); } catch (e) { return log("Mercado Livre:", e.message); }
  if (!token) return log("Mercado Livre: sem credenciais, pulando", list.length, "produto(s)");

  for (const group of chunk(list, 20)) {
    const ids = group.map((p) => p.source.itemId).join(",");
    try {
      const res = await fetch(
        `https://api.mercadolibre.com/items?ids=${ids}&attributes=id,price,original_price,status,thumbnail,pictures`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const arr = await res.json();
      if (!Array.isArray(arr)) throw new Error(JSON.stringify(arr));
      for (const r of arr) {
        const p = group.find((x) => x.source.itemId === (r.body?.id || r.body?.item_id || ""));
        if (!p) continue;
        if (r.code !== 200) { log(`ML ${p.id}: código ${r.code}`); continue; }
        const b = r.body;
        p.price = b.price;
        p.oldPrice = b.original_price && b.original_price > b.price ? b.original_price : null;
        p.available = b.status === "active";
        const pic = b.pictures?.[0]?.secure_url || b.thumbnail?.replace("http://", "https://");
        if (pic) p.photo = pic;
        log(`ML ${p.id}: R$ ${p.price}${p.available ? "" : " (inativo)"}`);
      }
    } catch (e) {
      log("Mercado Livre: erro ->", e.message);
    }
  }
}

// ---------------------------------------------------------------- Amazon PA-API 5.0
async function updateAmazon(products) {
  const { AMAZON_ACCESS_KEY: ak, AMAZON_SECRET_KEY: sk, AMAZON_PARTNER_TAG: tag } = env;
  const list = products.filter((p) => p.store === "amazon" && p.source?.asin);
  if (!list.length) return;
  if (!ak || !sk || !tag) return log("Amazon: sem credenciais, pulando", list.length, "produto(s)");

  const host = env.AMAZON_HOST || "webservices.amazon.com.br";
  const region = env.AMAZON_REGION || "us-east-1";
  const marketplace = env.AMAZON_MARKETPLACE || "www.amazon.com.br";
  const service = "ProductAdvertisingAPI";
  const target = "com.amazon.paapi5.v1.ProductAdvertisingAPIv1.GetItems";
  const uri = "/paapi5/getitems";

  for (const group of chunk(list, 10)) {
    const body = JSON.stringify({
      ItemIds: group.map((p) => p.source.asin),
      PartnerTag: tag,
      PartnerType: "Associates",
      Marketplace: marketplace,
      Resources: ["ItemInfo.Title", "Images.Primary.Large", "Offers.Listings.Price", "Offers.Listings.Availability.Type"],
    });

    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const date = amzDate.slice(0, 8);
    const headers = {
      "content-encoding": "amz-1.0",
      "content-type": "application/json; charset=utf-8",
      host,
      "x-amz-date": amzDate,
      "x-amz-target": target,
    };
    const signedHeaders = Object.keys(headers).sort().join(";");
    const canonical = [
      "POST", uri, "",
      ...Object.keys(headers).sort().map((k) => `${k}:${headers[k]}`), "",
      signedHeaders, sha256(body),
    ].join("\n");
    const scope = `${date}/${region}/${service}/aws4_request`;
    const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
    const kSigning = hmac(hmac(hmac(hmac(`AWS4${sk}`, date), region), service), "aws4_request");
    const signature = createHmac("sha256", kSigning).update(toSign, "utf8").digest("hex");

    try {
      const res = await fetch(`https://${host}${uri}`, {
        method: "POST",
        headers: {
          ...headers,
          Authorization: `AWS4-HMAC-SHA256 Credential=${ak}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
        },
        body,
      });
      const json = await res.json();
      for (const err of json.Errors || []) log("Amazon:", err.Code, err.Message);
      for (const item of json.ItemsResult?.Items || []) {
        const p = group.find((x) => x.source.asin === item.ASIN);
        if (!p) continue;
        const listing = item.Offers?.Listings?.[0];
        const price = listing?.Price?.Amount;
        p.available = !!price;
        p.price = price ?? null;
        const savings = listing?.Price?.Savings?.Amount;
        p.oldPrice = price && savings ? round2(price + savings) : null;
        if (item.Images?.Primary?.Large?.URL) p.photo = item.Images.Primary.Large.URL;
        log(`Amazon ${p.id}: ${price ? "R$ " + price : "sem oferta"}`);
      }
    } catch (e) {
      log("Amazon: erro ->", e.message);
    }
    await new Promise((r) => setTimeout(r, 1100)); // limite de 1 req/s
  }
}

// ---------------------------------------------------------------- Fotos originais
// Para produtos sem foto vinda das APIs, lê a imagem principal (og:image) da página do anúncio.
async function ogImage(url) {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 400000);
    const m =
      html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    const src = m?.[1]?.replace(/&amp;/g, "&");
    return src && /^https:\/\//.test(src) ? src : null;
  } catch {
    return null;
  }
}

async function fillPhotos(products) {
  for (const p of products) {
    const links = p.links?.length ? p.links : [p];
    if (p.photo || links.some((l) => l.photo)) continue;
    for (const l of links) {
      // Mercado Livre, Amazon e TikTok bloqueiam leitura automática da página: a foto deles vem só pela API.
      if (!l.url || /mercadoli|meli\.la|amazon\.|amzn\.|tiktok\./i.test(l.url)) continue;
      const src = await ogImage(l.url);
      if (src) { p.photo = src; log(`Foto ${p.id}: ok (${l.store || p.store})`); break; }
    }
    if (!p.photo) log(`Foto ${p.id}: não encontrada, mantendo a imagem atual`);
  }
}

// ---------------------------------------------------------------- main
const data = JSON.parse(await readFile(DATA, "utf8"));
const before = JSON.stringify(data.products);

// Cada produto pode ter vários links (um por loja). O robô atualiza link por link.
const targets = data.products.flatMap((p) =>
  p.links?.length ? p.links.map((l) => Object.assign(l, { id: `${p.id}:${l.store}` })) : [p]
);

await updateShopee(targets);
await updateMercadoLivre(targets);
await updateAmazon(targets);
await fillPhotos(data.products);

// Produto sem preço em nenhuma loja some do site (autoHidden) e volta sozinho quando tiver preço.
// manualHide: true continua escondendo para sempre, mesmo com preço.
const hasPrice = (x) => x.available !== false && typeof x.price === "number" && x.price > 0;
function setVisible(p, visible) {
  if (visible) {
    if (p.autoHidden) { delete p.autoHidden; if (!p.manualHide) delete p.active; }
  } else if (p.active !== false) {
    p.active = false; p.autoHidden = true;
  }
}

for (const p of data.products) {
  if (!p.links?.length) { setVisible(p, hasPrice(p)); continue; }
  for (const l of p.links) { delete l.id; delete l.image; }
  const priced = p.links.filter(hasPrice).sort((a, b) => a.price - b.price);
  const best = priced[0];
  const photo = best?.photo || p.links.find((l) => l.photo)?.photo;
  if (photo && !p.photoManual) p.photo = photo; // photoManual: true fixa a foto escolhida à mão
  for (const l of p.links) delete l.photo;
  if (!best) { setVisible(p, false); continue; } // sem preço em nenhuma loja
  setVisible(p, true);
  Object.assign(p, { store: best.store, url: best.url, price: best.price, oldPrice: best.oldPrice ?? null });
}

if (JSON.stringify(data.products) !== before) {
  data.updatedAt = new Date().toISOString();
  await writeFile(DATA, JSON.stringify(data, null, 2) + "\n");
  log("products.json atualizado");
} else {
  log("Nada mudou");
}
