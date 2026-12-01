#!/usr/bin/env node
/**
 * Busca os vídeos mais recentes e grava em data/videos.json.
 *   - TikTok   (Display API)                  -> TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REFRESH_TOKEN
 *   - Instagram (API com login do Instagram)  -> IG_TOKEN  (token de longa duração)
 *   - YouTube  (feed RSS público, sem chave)  -> YOUTUBE_CHANNEL_ID (ex.: UCxxxxxxxx)
 *
 * Plataforma sem credencial ou com erro mantém os vídeos que já estavam no arquivo.
 * Vídeos com "manual": true no JSON nunca são apagados.
 *
 * Ligação vídeo -> produto: escreva na legenda "produto 12" (ou "cód 12", "produtos 3, 4 e 5").
 * O número é o campo "video" do produto em data/products.json.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(ROOT, "data", "videos.json");
const env = process.env;
const MAX_PER_PLATFORM = 60;
const log = (...a) => console.log("•", ...a);

export function extractCodes(text = "") {
  const t = text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const codes = new Set();
  const re = /\b(?:produtos?|prod|cod(?:igo)?s?|itens?|item)\.?\s*(?:n[o°º.]*\s*)?#?\s*(\d{1,4}(?:\s*(?:,|e|&|\/)\s*#?\d{1,4})*)/g;
  for (const m of t.matchAll(re)) for (const n of m[1].match(/\d{1,4}/g)) codes.add(String(Number(n)));
  return [...codes];
}

async function saveIfChanged(file, value, old) {
  if (file && value && value !== old) await writeFile(file, value);
}

// ---------------------------------------------------------------- TikTok
async function fetchTikTok() {
  const { TIKTOK_CLIENT_KEY: key, TIKTOK_CLIENT_SECRET: secret, TIKTOK_REFRESH_TOKEN: refresh } = env;
  if (!key || !secret || !refresh) return log("TikTok: sem credenciais, mantendo vídeos atuais"), null;

  const tok = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: key, client_secret: secret, grant_type: "refresh_token", refresh_token: refresh }),
  }).then((r) => r.json());
  if (!tok.access_token) throw new Error("token TikTok: " + JSON.stringify(tok));
  await saveIfChanged(env.TIKTOK_NEW_REFRESH_TOKEN_FILE, tok.refresh_token, refresh);

  const fields = "id,title,video_description,cover_image_url,share_url,create_time";
  const out = [];
  let cursor;
  for (let page = 0; page < 3 && out.length < MAX_PER_PLATFORM; page++) {
    const res = await fetch(`https://open.tiktokapis.com/v2/video/list/?fields=${fields}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tok.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ max_count: 20, ...(cursor ? { cursor } : {}) }),
    }).then((r) => r.json());
    if (res.error?.code && res.error.code !== "ok") throw new Error(JSON.stringify(res.error));
    for (const v of res.data?.videos || []) {
      const caption = v.video_description || v.title || "";
      out.push({
        id: `tt-${v.id}`,
        platform: "tiktok",
        url: v.share_url,
        thumb: v.cover_image_url,
        caption,
        date: new Date(v.create_time * 1000).toISOString(),
      });
    }
    if (!res.data?.has_more) break;
    cursor = res.data.cursor;
  }
  log(`TikTok: ${out.length} vídeo(s)`);
  return out;
}

// ---------------------------------------------------------------- Instagram
async function fetchInstagram() {
  let token = env.IG_TOKEN;
  if (!token) return log("Instagram: sem token, mantendo vídeos atuais"), null;

  // Renova o token (vale 60 dias) uma vez por dia
  if (env.IG_REFRESH === "true") {
    const r = await fetch(
      `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${token}`
    ).then((r) => r.json());
    if (r.access_token) {
      await saveIfChanged(env.IG_NEW_TOKEN_FILE, r.access_token, token);
      token = r.access_token;
      log("Instagram: token renovado");
    } else log("Instagram: não renovou o token ->", JSON.stringify(r.error || r));
  }

  const fields = "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp";
  const res = await fetch(`https://graph.instagram.com/me/media?fields=${fields}&limit=50&access_token=${token}`)
    .then((r) => r.json());
  if (res.error) throw new Error(JSON.stringify(res.error));
  const out = (res.data || [])
    .filter((m) => m.media_type === "VIDEO")
    .slice(0, MAX_PER_PLATFORM)
    .map((m) => ({
      id: `ig-${m.id}`,
      platform: "instagram",
      url: m.permalink,
      thumb: m.thumbnail_url || m.media_url,
      caption: m.caption || "",
      date: new Date(m.timestamp).toISOString(),
    }));
  log(`Instagram: ${out.length} vídeo(s)`);
  return out;
}

// ---------------------------------------------------------------- YouTube
const decode = (s = "") =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

async function fetchYouTube() {
  const id = env.YOUTUBE_CHANNEL_ID;
  if (!id) return log("YouTube: sem YOUTUBE_CHANNEL_ID, mantendo vídeos atuais"), null;
  const xml = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  });
  const pick = (block, re) => decode(block.match(re)?.[1] || "");
  const out = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const vid = pick(e, /<yt:videoId>(.*?)<\/yt:videoId>/);
    const title = pick(e, /<title>([\s\S]*?)<\/title>/);
    const desc = pick(e, /<media:description>([\s\S]*?)<\/media:description>/);
    return {
      id: `yt-${vid}`,
      platform: "youtube",
      url: pick(e, /<link rel="alternate" href="(.*?)"/) || `https://www.youtube.com/watch?v=${vid}`,
      thumb: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      caption: title,
      codesText: `${title}\n${desc}`,
      date: new Date(pick(e, /<published>(.*?)<\/published>/)).toISOString(),
    };
  });
  log(`YouTube: ${out.length} vídeo(s)`);
  return out;
}

// ---------------------------------------------------------------- main
let data = { updatedAt: null, videos: [] };
try { data = JSON.parse(await readFile(FILE, "utf8")); } catch {}
const before = JSON.stringify(data.videos);

const sources = { tiktok: fetchTikTok, instagram: fetchInstagram, youtube: fetchYouTube };
let videos = data.videos || [];

for (const [platform, fn] of Object.entries(sources)) {
  let fresh;
  try { fresh = await fn(); } catch (e) { log(`${platform}: erro ->`, e.message); }
  if (!fresh) continue; // mantém os antigos
  videos = videos.filter((v) => v.platform !== platform || v.manual);
  const manualIds = new Set(videos.map((v) => v.id));
  videos.push(...fresh.filter((v) => !manualIds.has(v.id)));
}

for (const v of videos) {
  if (!v.manual || !v.codes) v.codes = extractCodes(v.codesText || v.caption);
  delete v.codesText;
}
videos.sort((a, b) => new Date(b.date) - new Date(a.date));
data.videos = videos;

if (JSON.stringify(videos) !== before) {
  data.updatedAt = new Date().toISOString();
  await writeFile(FILE, JSON.stringify(data, null, 2) + "\n");
  log(`videos.json atualizado (${videos.length} vídeos)`);
} else log("Nada mudou");
