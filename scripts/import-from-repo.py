"""Converte o catálogo publicado do projeto antigo (frontend/public/cache) para data/*.json deste site."""
import json, re, sys
from pathlib import Path

src = Path(sys.argv[1])            # .../frontend/public/cache
out = Path(sys.argv[2])            # .../delonge-shop/data
STORE = {"tiktokshop": "tiktok"}

def price(v):
    if v in (None, ""): return None
    t = re.sub(r"[^\d,\.]", "", str(v).replace(" ", ""))
    if "," in t: t = t.replace(".", "").replace(",", ".")
    elif t.count(".") == 1 and len(t.split(".")[1]) == 3: t = t.replace(".", "")
    try: return round(float(t), 2) or None
    except ValueError: return None

def source(store, url):
    if store == "mercadolivre":
        m = re.search(r"MLB-?(\d{6,})", url)
        if m and "/p/" not in url: return {"itemId": f"MLB{m.group(1)}"}
    if store == "amazon":
        m = re.search(r"/dp/([A-Z0-9]{10})", url)
        if m: return {"asin": m.group(1)}
    if store == "shopee":
        m = re.search(r"shopee\.com\.br/(?:product/|[^/?]+/|.*-i\.)(\d+)[/.](\d+)", url)
        if m: return {"shopId": m.group(1), "itemId": m.group(2)}
    return None

products_src = json.loads((src / "products.json").read_text())
settings = json.loads((src / "settings.json").read_text())
home = json.loads((src / "home.json").read_text())

products_src.sort(key=lambda p: p.get("created_at", ""))
products, videos, seen = [], [], set()
for i, p in enumerate(products_src, 1):
    code = str(i)
    links = []
    for l in p.get("purchase_links") or []:
        store = STORE.get(l["marketplace"], l["marketplace"])
        link = {"store": store, "url": l["url"].strip(), "price": price(l.get("price"))}
        s = source(store, link["url"])
        if s: link["source"] = s
        links.append(link)
    priced = [l for l in links if l["price"]]
    best = min(priced, key=lambda l: l["price"]) if priced else links[0]
    lists = []
    if p.get("delonge_choice") or p.get("featured"): lists.append("recomendacoes")
    if p.get("tested") or p.get("recently_tested"): lists.append("testes")
    vurl = p.get("tiktok_url") or p.get("video_url") or p.get("instagram_url") or ""
    promo = price(p.get("promo_price"))
    products.append({
        "id": p["slug"], "title": p["name"], "image": (p.get("images") or [""])[0],
        "store": best["store"], "url": best["url"], "price": best["price"],
        "oldPrice": None, "links": links, "category": p.get("category") or "",
        "score": p.get("score"), "video": code, "lists": lists,
        "featured": bool(p.get("delonge_choice")), **({"testVideo": vurl} if vurl else {}),
    })
    for key, plat in (("tiktok_url", "tiktok"), ("video_url", None), ("instagram_url", "instagram")):
        u = (p.get(key) or "").strip()
        if not u or u in seen: continue
        seen.add(u)
        platform = plat or ("youtube" if "youtu" in u else "tiktok" if "tiktok" in u else "instagram")
        yt = re.search(r"(?:youtu\.be/|shorts/|v=)([\w-]{11})", u)
        videos.append({
            "id": f"p{code}-{platform}", "platform": platform, "url": u,
            "thumb": f"https://i.ytimg.com/vi/{yt.group(1)}/hqdefault.jpg" if yt else (p.get("images") or [""])[0],
            "caption": f"Testei: {p['name']}", "date": p.get("updated_at") or p.get("created_at"),
            "codes": [code], "manual": True,
        })

for v in home.get("videos", []):
    u = v.get("youtube_url", "")
    if not u or u in seen: continue
    seen.add(u)
    yt = re.search(r"(?:youtu\.be/|shorts/|v=)([\w-]{11})", u)
    videos.append({"id": f"v-{v['id']}", "platform": v.get("platform", "youtube"), "url": u,
                   "thumb": v.get("thumbnail") or (f"https://i.ytimg.com/vi/{yt.group(1)}/hqdefault.jpg" if yt else ""),
                   "caption": v["title"], "date": v["created_at"], "codes": [], "manual": True})

videos.sort(key=lambda v: v["date"] or "", reverse=True)
data = {"updatedAt": max(p.get("updated_at", "") for p in products_src),
        "social": {k: settings.get(k) for k in ("tiktok", "instagram", "youtube")} | {"whatsapp": settings.get("whatsapp_channel")},
        "analytics": {k: settings.get(k) for k in ("ga4_id", "meta_pixel_id", "tiktok_pixel_id")},
        "products": products}
(out / "products.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
(out / "videos.json").write_text(json.dumps({"updatedAt": None, "videos": videos}, ensure_ascii=False, indent=2) + "\n")
print(len(products), "produtos,", len(videos), "vídeos,",
      sum(1 for p in products for l in p["links"] if l.get("source")), "links com ID p/ preço automático")
print("recomendações", sum("recomendacoes" in p["lists"] for p in products), "testes", sum("testes" in p["lists"] for p in products))
