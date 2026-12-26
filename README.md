# Delonge Shop: site de link na bio

Um site leve que reúne os produtos de afiliado da Shopee, Mercado Livre, Amazon e TikTok Shop.
Os preços são atualizados sozinhos a cada 6 horas pelas APIs oficiais.

```
index.html / styles.css / app.js   → o site
data/products.json                 → SEUS PRODUTOS (o único arquivo que você edita)
scripts/update-prices.mjs          → busca preços nas APIs
.github/workflows/update-prices.yml→ roda o script automaticamente (GitHub Actions)
```

## 1. Colocar no ar (grátis, GitHub Pages)

1. Crie uma conta no GitHub e um repositório **público** chamado `delonge-shop`.
2. Envie todos estes arquivos para ele (botão "Add file → Upload files").
3. Vá em **Settings → Pages → Branch: main / root → Save**.
4. Em 1 ou 2 minutos o site estará em `https://SEU_USUARIO.github.io/delonge-shop/`. Esse é o link da bio.
5. (Opcional) Compre um domínio como `delongeshop.com.br` (registro.br) e configure em Settings → Pages → Custom domain.

## 2. Cadastrar produtos (`data/products.json`)

> Os 23 produtos do site antigo já foram importados (`scripts/import-from-repo.py`).
> Produto vendido em várias lojas usa a lista `links`. O site mostra a loja mais barata no botão principal
> e as outras em "Também na…". O robô de preços atualiza cada link.
>
> ```json
> "links": [
>   { "store": "shopee", "url": "https://s.shopee.com.br/...", "price": 79.99, "source": { "shopId": "1", "itemId": "2" } },
>   { "store": "mercadolivre", "url": "https://meli.la/...", "price": 99.27, "source": { "itemId": "MLB123" } }
> ]
> ```
> Lojas aceitas: `shopee`, `mercadolivre`, `amazon`, `tiktok`, `aliexpress`, `magalu`. Campo `score` mostra a nota (★ 8,5).


Cada produto é um bloco assim:

```json
{
  "id": "fone-bluetooth-x",
  "title": "Fone Bluetooth X com cancelamento de ruído",
  "store": "shopee",
  "url": "https://s.shopee.com.br/SEU_LINK",
  "image": "",
  "price": 59.90,
  "category": "Eletrônicos",
  "video": "12",
  "featured": true,
  "source": { "shopId": "123456789", "itemId": "987654321" }
}
```

| Campo | O que é |
|---|---|
| `store` | `shopee`, `mercadolivre`, `amazon` ou `tiktok` |
| `url` | **seu link de afiliado** (o script nunca troca esse link) |
| `video` | número que você fala no vídeo ("produto 12 no link da bio"); o seguidor busca por ele no site |
| `featured` | `true` coloca o produto no topo |
| `image` | pode deixar vazio: a API preenche (exceto TikTok) |
| `source` | ID do produto na loja, usado pra buscar o preço (veja abaixo) |
| `active` | `false` esconde o produto sem apagar |

**Onde achar o `source`:**
- **Shopee:** no link `shopee.com.br/produto-i.123456789.987654321` → `shopId` = 123456789, `itemId` = 987654321
- **Mercado Livre:** o código `MLB1234567890` no link do anúncio → `"itemId": "MLB1234567890"`
- **Amazon:** o ASIN (ex.: `B0ABC12345`) no link `/dp/B0ABC12345` → `"asin": "B0ABC12345"`
- **TikTok Shop:** não tem `source`; preço e foto são manuais (veja a seção 4)

## 3. Chaves das APIs (você cria, com a sua conta)

Coloque cada chave em **GitHub → repositório → Settings → Secrets and variables → Actions → New repository secret**.
Nunca coloque as chaves dentro dos arquivos do site.

### Shopee: Affiliate Open API
1. Entre em https://affiliate.shopee.com.br → menu **Open API** (se não aparecer, peça acesso pelo suporte do programa de afiliados).
2. Copie o **AppID** e o **Secret**.
3. Secrets: `SHOPEE_APP_ID`, `SHOPEE_SECRET`

### Mercado Livre
1. Crie um app em https://developers.mercadolivre.com.br/devcenter (Redirect URI: `https://SEU_USUARIO.github.io/delonge-shop/`).
2. Faça a autorização OAuth uma vez para obter o `refresh_token` (passo a passo: https://developers.mercadolivre.com.br/pt_br/autenticacao-e-autorizacao).
3. Secrets: `ML_CLIENT_ID`, `ML_CLIENT_SECRET`, `ML_REFRESH_TOKEN`
4. O ML troca o refresh_token a cada uso. Para o robô salvar o novo sozinho, crie um token em
   GitHub → Settings → Developer settings → **Fine-grained token** com permissão *Secrets: Read and write* neste repositório,
   e salve como secret `GH_PAT`.
5. Os links de afiliado do ML você gera no painel de afiliados (barra de afiliado → "Compartilhar").

### Amazon: Product Advertising API 5.0
1. Precisa ser aprovado no Amazon Associados (https://associados.amazon.com.br) **e ter feito 3 vendas qualificadas** para liberar a API.
2. Ferramentas → Product Advertising API → **Adicionar credenciais**.
3. Secrets: `AMAZON_ACCESS_KEY`, `AMAZON_SECRET_KEY`, `AMAZON_PARTNER_TAG` (seu ID, ex.: `delonge-20`)
4. ⚠️ A Amazon anunciou a migração da PA-API 5.0 para uma API nova ("Creators API"). Se aparecer erro de
   API descontinuada no log, me avise que eu adapto o script.

Depois de salvar os secrets: aba **Actions → Atualizar preços → Run workflow** para testar na hora.
O log mostra o preço que veio de cada produto.

## 4. TikTok Shop

O TikTok **não oferece API pública** para afiliados puxarem preço ou a vitrine. Então, para os produtos do TikTok:
1. No app: Perfil → **Vitrine** (ou Central de Afiliados) → produto → **Compartilhar → Copiar link**.
2. Cole em `url`, preencha `title`, `price` e `image` (copie o endereço da imagem do produto) manualmente.

Dica: muitos produtos do TikTok Shop também estão na Shopee ou no Mercado Livre. Cadastrar a versão dessas
lojas faz o preço atualizar sozinho.

## Testar no computador

```bash
npx serve .
```
Depois abra http://localhost:3000. Para rodar o atualizador local: `node scripts/update-prices.mjs` (com as variáveis de ambiente das chaves).

## 5. Abas: Produtos, Recomendações, Testes e Vídeos

Cada aba tem um link próprio para usar nos stories ou na descrição:
`…/delonge-shop/#recomendacoes`, `#testes`, `#videos`.

**Recomendações e Testes:** em `data/products.json`, adicione no produto:

```json
"lists": ["recomendacoes"],           // aparece em Recomendações
"lists": ["testes"],                  // aparece em Testes
"lists": ["testes", "recomendacoes"], // nas duas
"note": "Uso todo dia, bateria dura muito"   // (opcional) sua opinião no card
```

**Indicações do Delonge na Área** (`#indicacoes`): os produtos indicados nos vídeos do canal. O mais recente aparece primeiro.

```json
"lists": ["indicacoes"],
"indicacao": {
  "date": "2026-12-25",                      // dia da indicação (define a ordem)
  "note": "por que eu indico",               // opcional
  "para": "pra quem serve",                  // opcional
  "naoServe": "pra quem não serve",          // opcional
  "video": "https://youtu.be/..."            // opcional: vídeo do canal (botão ▶)
}
```

Na aba Testes o produto ganha um botão ▶ que abre o vídeo do teste. O vídeo é achado sozinho pelo número
(veja abaixo), ou você pode fixar um com `"testVideo": "https://www.tiktok.com/@.../video/..."`.

**Vídeos (automático):** a cada 30 minutos o robô procura vídeos novos no TikTok, Instagram (Reels) e YouTube
e coloca na aba Vídeos. Some de 30 min a ~1 h depois de postar.

👉 **Na legenda do vídeo escreva `produto 12`** (ou `cód 12`, `produtos 3, 4 e 5`). O site liga o vídeo ao produto
que tem `"video": "12"` e mostra o botão **🛍️ Ver produto** embaixo do vídeo.

### Chaves dos vídeos (Secrets do GitHub)

**YouTube (o mais fácil, não precisa de chave):**
GitHub → Settings → Secrets and variables → Actions → aba **Variables** → `YOUTUBE_CHANNEL_ID`
(o código `UC…` do canal: YouTube → seu perfil → Configurações → Configurações avançadas).

**Instagram:** a conta precisa ser **Profissional (Criador ou Empresa)**.
1. https://developers.facebook.com → Criar app → caso de uso "Gerenciar mensagens e conteúdo no Instagram".
2. Em **API com login do Instagram** → *Gerar tokens de acesso* → adicione sua conta e copie o token.
3. Secret: `IG_TOKEN`. O robô renova esse token todo dia sozinho (precisa do `GH_PAT`, seção 3).

**TikTok:**
1. https://developers.tiktok.com → Manage apps → Connect an app → adicione os produtos **Login Kit** e **Display API**
   com os escopos `user.info.basic` e `video.list`. Redirect URI: o endereço do seu site.
2. Envie o app para revisão (enquanto não aprovar, funciona em modo *Sandbox* com a sua conta adicionada como usuário de teste).
3. Pegue o refresh token uma única vez:
   ```bash
   node scripts/tiktok-token.mjs url SUA_CLIENT_KEY https://SEU_USUARIO.github.io/delonge-shop/
   ```
   Abra o link, autorize, copie o `code=` da barra de endereço e rode:
   ```bash
   node scripts/tiktok-token.mjs code SUA_CLIENT_KEY SEU_CLIENT_SECRET https://SEU_USUARIO.github.io/delonge-shop/ CODIGO
   ```
4. Secrets: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REFRESH_TOKEN`.

Teste em **Actions → Atualizar vídeos → Run workflow**.
Enquanto uma rede não estiver configurada, os vídeos dela que já estão em `data/videos.json` continuam no site,
então dá para adicionar vídeos à mão também (coloque `"manual": true` para o robô nunca apagar).
