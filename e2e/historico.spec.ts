import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const API = "http://localhost:3399";

/** Define o X-Cliente-Id antes de o site carregar (o site só gera um ao falar com a API). */
async function definirCliente(page: Page): Promise<string> {
  const id = crypto.randomUUID();
  await page.addInitScript((valor) => {
    if (localStorage.getItem("link-guard:cliente-id") === null) {
      localStorage.setItem("link-guard:cliente-id", valor);
    }
  }, id);
  return id;
}

async function criarPelaApi(request: APIRequestContext, clienteId: string, url: string) {
  const r = await request.post(`${API}/api/analises`, {
    headers: { "X-Cliente-Id": clienteId },
    data: { texto: `veja ${url}` },
  });
  expect(r.status()).toBe(201);
}

test("HI-02: lista as análises da mais recente para a mais antiga", async ({ page, request }) => {
  const clienteId = await definirCliente(page);
  await page.goto("/#/");
  for (const n of [1, 2, 3]) {
    await criarPelaApi(request, clienteId, `https://site${n}.example/p`);
  }
  await page.goto("/#/historico");
  const links = page.getByRole("list").getByRole("link");
  await expect(links).toHaveText([
    "https://site3.example/p",
    "https://site2.example/p",
    "https://site1.example/p",
  ]);
});

test("HI-02: análise feita pelo site aparece no histórico com o rótulo do veredito", async ({
  page,
}) => {
  await page.goto("/#/");
  await page.getByLabel("Mensagem recebida").fill("olha https://promo-falso.example/hist");
  await page.getByRole("button", { name: "Analisar" }).click();
  await expect(page.getByRole("region", { name: "Resultado" })).toBeVisible();
  await page.getByRole("link", { name: "Histórico" }).click();
  const item = page.getByRole("listitem").filter({ hasText: "https://promo-falso.example/hist" });
  await expect(item).toContainText("Golpe");
});

test("HI-02: com 51 análises, backend e tela mostram só as 50 mais recentes", async ({
  page,
  request,
}) => {
  const clienteId = await definirCliente(page);
  for (let n = 1; n <= 51; n++) {
    await criarPelaApi(request, clienteId, `https://lote${n}.example/p`);
  }
  const lista = await request.get(`${API}/api/analises`, {
    headers: { "X-Cliente-Id": clienteId },
  });
  const { itens } = (await lista.json()) as { itens: { url_analisada: string }[] };
  expect(itens).toHaveLength(50);
  expect(itens[0]?.url_analisada).toBe("https://lote51.example/p");
  expect(itens[49]?.url_analisada).toBe("https://lote2.example/p");

  await page.goto("/#/historico");
  const links = page.getByRole("list").getByRole("link");
  await expect(links).toHaveCount(50);
  await expect(links.first()).toHaveText("https://lote51.example/p");
  await expect(links.last()).toHaveText("https://lote2.example/p");
});

// A tela também corta em 50, mesmo se a API devolver mais (defesa do lado do site).
test("HI-02: a tela mostra só as 50 mais recentes quando a API devolve 51", async ({ page }) => {
  const itens = Array.from({ length: 51 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    criada_em: new Date(Date.UTC(2026, 0, 1, 12, 0, 51 - i)).toISOString(),
    texto: "x",
    url_analisada: `https://exemplo${51 - i}.example/p`,
    outras_urls: 0,
    veredito: {
      classificacao: "safe",
      confianca: 0.6,
      marca_imitada: null,
      motivos: ["ok"],
      recomendacao: "ok",
      sinais_de_manipulacao: false,
    },
    tokens_entrada: 1,
    tokens_saida: 1,
    custo_usd: 0,
    latencia_ms: 1,
  }));
  await page.route("**/api/analises", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ itens }),
    });
  });
  await page.goto("/#/historico");
  const links = page.getByRole("list").getByRole("link");
  await expect(links).toHaveCount(50);
  await expect(links.first()).toHaveText("https://exemplo51.example/p");
  await expect(links.last()).toHaveText("https://exemplo2.example/p");
});

test("HI-02: outro cliente não vê as análises e vê a lista vazia", async ({
  page,
  browser,
  request,
}) => {
  const clienteId = await definirCliente(page);
  await page.goto("/#/");
  await criarPelaApi(request, clienteId, "https://privado.example/p");
  await page.goto("/#/historico");
  await expect(page.getByRole("link", { name: "https://privado.example/p" })).toBeVisible();

  const outroContexto = await browser.newContext();
  try {
    const outra = await outroContexto.newPage();
    const outroId = await definirCliente(outra);
    await outra.goto("/#/historico");
    expect(outroId).not.toBe(clienteId);
    await expect(
      outra.getByText("Você ainda não analisou nenhuma mensagem neste navegador."),
    ).toBeVisible();
    await expect(outra.getByRole("link", { name: "https://privado.example/p" })).toHaveCount(0);
  } finally {
    await outroContexto.close();
  }
});

test("HI-03: abrir uma análise mostra o veredito e a linha do tempo das tool calls", async ({
  page,
  request,
}) => {
  const clienteId = await definirCliente(page);
  await page.goto("/#/");
  await criarPelaApi(request, clienteId, "https://login-falso.example/entrar");
  await page.goto("/#/historico");
  await page.getByRole("link", { name: "https://login-falso.example/entrar" }).click();

  await expect(page).toHaveURL(/#\/analises\/.+/);
  await expect(page.getByRole("heading", { name: "Detalhe da análise", level: 1 })).toBeVisible();

  const resultado = page.getByRole("region", { name: "Resultado" });
  await expect(resultado).toContainText("Golpe");
  await expect(resultado).toContainText("Confiança: 90%");
  await expect(resultado).toContainText("O endereço tem sinais típicos de golpe.");
  await expect(page.getByText("veja https://login-falso.example/entrar")).toBeVisible();

  await expect(page.getByRole("heading", { name: "Como o agente chegou nisso" })).toBeVisible();
  const passos = page
    .getByRole("list", { name: "Como o agente chegou nisso" })
    .getByRole("listitem");
  await expect(passos).toHaveCount(2); // analisar_url (AG-16) e o veredito
  const passo = passos.last();
  await expect(passo.locator("code.passo__tool")).toHaveText("registrar_veredito");
  await expect(passo).toContainText("Deu certo");
  await expect(passo.locator(".passo__latencia")).toHaveText(/^\d[\d.]* ms$/);
  await expect(passo.locator(".passo__resultado")).not.toBeEmpty();

  await passo.getByText("Argumentos").click();
  const argumentos = passo.locator("details", { hasText: "Argumentos" }).locator("pre");
  await expect(argumentos).toContainText("dangerous");
  await expect(argumentos).toContainText("O endereço tem sinais típicos de golpe.");
});
