#!/usr/bin/env node
/**
 * Ajuda a pegar o TIKTOK_REFRESH_TOKEN (só precisa fazer UMA vez).
 *
 * 1) node scripts/tiktok-token.mjs url  CLIENT_KEY  REDIRECT_URI
 *    -> abre o link que aparecer, autoriza com a sua conta do TikTok.
 *    -> você vai cair no REDIRECT_URI com ?code=XXXX na barra de endereço. Copie o code.
 * 2) node scripts/tiktok-token.mjs code CLIENT_KEY CLIENT_SECRET REDIRECT_URI CODE
 *    -> mostra o refresh_token. Salve como secret TIKTOK_REFRESH_TOKEN no GitHub.
 */
const [mode, ...a] = process.argv.slice(2);

if (mode === "url") {
  const [key, redirect] = a;
  const u = new URL("https://www.tiktok.com/v2/auth/authorize/");
  u.search = new URLSearchParams({
    client_key: key, scope: "user.info.basic,video.list", response_type: "code",
    redirect_uri: redirect, state: "delonge",
  });
  console.log(u.toString());
} else if (mode === "code") {
  const [key, secret, redirect, code] = a;
  const r = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: key, client_secret: secret, code: decodeURIComponent(code),
      grant_type: "authorization_code", redirect_uri: redirect,
    }),
  }).then((r) => r.json());
  if (r.refresh_token) console.log("\nTIKTOK_REFRESH_TOKEN =", r.refresh_token, "\n");
  else console.error(r);
} else {
  console.log("Uso: veja o comentário no topo deste arquivo.");
}
