#!/usr/bin/env node
/**
 * Procura cada produto do site na Shopee e na Amazon (APIs oficiais de afiliado)
 * e grava os candidatos em data/offers-candidates.json para revisão.
 * Nada é adicionado ao site automaticamente: os links certos são copiados para products.json depois de revisados.
 * Os links retornados já são de afiliado (offerLink da Shopee / detailPageURL com seu partnerTag na Amazon).
 */
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("•", ...a);

// Termos curtos funcionam melhor na busca que o título inteiro.
const keywords = (p) => (p.search || p.title).replace(/[|–—()\[\]™®"“”]/g, " ").split(/\s+/).filter(Boolean).slice(0, 8).join(" ");

async function shopee(q) {
  const { SHOPEE_APP_ID: appId, SHOPEE_SECRET: secret } = env;
  if (!appId || !secret) return [];
  const query = `{ productOfferV2(keyword: ${JSON.stringify(q)}, limit: 5, page: 1) {
    nodes { itemId shopId productName priceMin priceDiscountRate imageUrl offerLink sales ratingStar shopName } } }`;
  const payload = JSON.stringify({ query });
  const ts = Math.floor(Date.now() / 1000);
  const sig = createHash("sha256").update(`${appId}${ts}${payload}${secret}`).digest("hex");
  const res = await fetch("https://open-api.affiliate.shopee.com.br/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `SHA256 Credential=${appId}, Timestamp=${ts}, Signature=${sig}` },
    body: payload,
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors).slice(0, 200));
  return (json.data?.productOfferV2?.nodes || []).map((n) => ({
    store: "shopee",
    title: n.productName,
    price: Number(n.priceMin),
    url: n.offerLink,
    image: n.imageUrl,
    sales: n.sales,
    rating: n.ratingStar,
    seller: n.shopName,
    source: { shopId: String(n.shopId), itemId: String(n.itemId) },
  }));
}

let amzToken;
async function amazon(q) {
  const { AMAZON_ACCESS_KEY: id, AMAZON_SECRET_KEY: secret, AMAZON_PARTNER_TAG: tag } = env;
  if (!id || !secret || !tag) return [];
  if (!amzToken) {
    const r = await fetch("https://api.amazon.com/auth/o2/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "client_credentials", client_id: id, client_secret: secret, scope: "creatorsapi::default" }),
    });
    amzToken = (await r.json()).access_token;
    if (!amzToken) throw new Error("token Amazon");
  }
  await sleep(1100);
  const marketplace = "www.amazon.com.br";
  const res = await fetch("https://creatorsapi.amazon/catalog/v1/searchItems", {
    method: "POST",
    headers: { Authorization: `Bearer ${amzToken}`, "Content-Type": "application/json", "x-marketplace": marketplace },
    body: JSON.stringify({
      keywords: q,
      marketplace,
      partnerTag: tag,
      itemCount: 5,
      resources: ["itemInfo.title", "images.primary.large", "offersV2.listings.price"],
    }),
  });
  const json = await res.json();
  if (json.errors && !json.searchResult) throw new Error(JSON.stringify(json.errors).slice(0, 200));
  return (json.searchResult?.items || []).map((it) => ({
    store: "amazon",
    title: it.itemInfo?.title?.displayValue,
    price: it.offersV2?.listings?.[0]?.price?.money?.amount ?? null,
    url: it.detailPageURL,
    image: it.images?.primary?.large?.url,
    source: { asin: it.asin },
  }));
}

const data = JSON.parse(await readFile(path.join(ROOT, "data", "products.json"), "utf8"));
const only = env.ONLY ? env.ONLY.split(",").map((s) => s.trim()) : null;
const out = { generatedAt: new Date().toISOString(), products: [] };

for (const p of data.products) {
  if (only && !only.includes(p.id)) continue;
  const q = keywords(p);
  const entry = { id: p.id, title: p.title, query: q, current: (p.links || []).map((l) => ({ store: l.store, price: l.price ?? null, source: l.source || null })), candidates: [] };
  for (const [name, fn] of [["Shopee", shopee], ["Amazon", amazon]]) {
    try {
      const found = await fn(q);
      entry.candidates.push(...found);
      log(`${p.id} | ${name}: ${found.length}`);
    } catch (e) {
      log(`${p.id} | ${name}: erro ->`, e.message);
    }
  }
  out.products.push(entry);
}

await writeFile(path.join(ROOT, "data", "offers-candidates.json"), JSON.stringify(out, null, 2) + "\n");
log("data/offers-candidates.json gerado");
