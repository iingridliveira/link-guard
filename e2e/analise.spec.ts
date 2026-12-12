import { expect, test, type Page, type Route } from "@playwright/test";

const API = "http://localhost:3399";
const URL_GOLPE = "https://promo-falso.example/x";

async function digitarEAnalisar(page: Page, texto: string) {
  await page.getByLabel("Mensagem recebida").fill(texto);
  await page.getByRole("button", { name: "Analisar" }).click();
}

function erroApi(
  status: number,
  codigo: string,
  mensagem: string,
  extra: Record<string, string> = {},
) {
  return (route: Route) =>
    route.fulfill({
      status,
      contentType: "application/json",
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Expose-Headers": "Retry-After",
        ...extra,
      },
      body: JSON.stringify({ erro: { codigo, mensagem } }),
    });
}

/** Só intercepta o POST; o GET da lista continua passando. */
async function interceptarPost(page: Page, tratar: (route: Route) => Promise<void>) {
  await page.route("**/api/analises", async (route) => {
    if (route.request().method() === "POST") await tratar(route);
    else await route.fallback();
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/#/");
});

test("AL-01: com várias URLs analisa a primeira e informa quantas outras foram encontradas", async ({
  page,
}) => {
  await digitarEAnalisar(
    page,
    "veja https://promo-falso.example/x e também https://exemplo.com.br/a https://outro.example/b",
  );
  const resultado = page.getByRole("region", { name: "Resultado" });
  await expect(resultado).toContainText(`Link analisado: ${URL_GOLPE}`);
  await expect(resultado).toContainText("mais 2 links");
  await expect(resultado).toContainText("analisamos só o primeiro");
});

test("AL-01: com uma única URL não menciona outros links", async ({ page }) => {
  await digitarEAnalisar(page, `olha ${URL_GOLPE}`);
  const resultado = page.getByRole("region", { name: "Resultado" });
  await expect(resultado).toContainText(`Link analisado: ${URL_GOLPE}`);
  await expect(resultado).not.toContainText("analisamos só o primeiro");
});

test("AL-05: mostra classificação, confiança, motivos e recomendação de um golpe", async ({
  page,
}) => {
  await digitarEAnalisar(page, `olha ${URL_GOLPE}`);
  const resultado = page.getByRole("region", { name: "Resultado" });
  await expect(resultado.getByText("Golpe", { exact: true })).toBeVisible();
  await expect(resultado).toContainText("Confiança: 90%");
  await expect(resultado.getByRole("list", { name: "Motivos" }).getByRole("listitem")).toHaveText([
    "O endereço tem sinais típicos de golpe.",
  ]);
  await expect(resultado.getByRole("heading", { name: "O que fazer" })).toBeVisible();
  await expect(resultado).toContainText("Não clique no link nem informe dados pessoais.");
  await expect(resultado).not.toContainText("Imita a marca");
});

test("AL-05: um link sem sinais de golpe aparece como 'Parece seguro'", async ({ page }) => {
  await digitarEAnalisar(page, "meu site https://exemplo.com.br/contato");
  const resultado = page.getByRole("region", { name: "Resultado" });
  await expect(resultado.getByText("Parece seguro", { exact: true })).toBeVisible();
  await expect(resultado).toContainText("Confiança: 60%");
  await expect(resultado).toContainText("Nenhum sinal de golpe encontrado no endereço.");
});

test("AL-05: mostra a marca imitada e no máximo 5 motivos quando a API os devolve", async ({
  page,
}) => {
  await interceptarPost(page, async (route) => {
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        id: "00000000-0000-4000-8000-000000000001",
        criada_em: new Date().toISOString(),
        texto: "x",
        url_analisada: "https://banco-falso.example/login",
        outras_urls: 0,
        veredito: {
          classificacao: "dangerous",
          confianca: 0.97,
          marca_imitada: "Banco Exemplo",
          motivos: ["motivo 1", "motivo 2", "motivo 3", "motivo 4", "motivo 5"],
          recomendacao: "Apague a mensagem.",
          sinais_de_manipulacao: false,
        },
        tokens_entrada: 1,
        tokens_saida: 1,
        custo_usd: 0,
        latencia_ms: 1,
      }),
    });
  });
  await digitarEAnalisar(page, "https://banco-falso.example/login");
  const resultado = page.getByRole("region", { name: "Resultado" });
  await expect(resultado).toContainText("Imita a marca: Banco Exemplo");
  await expect(resultado).toContainText("Confiança: 97%");
  await expect(resultado.getByRole("list", { name: "Motivos" }).getByRole("listitem")).toHaveCount(
    5,
  );
});

test("AL-06: enquanto analisa mostra o carregamento e as etapas já concluídas", async ({
  page,
}) => {
  let liberar!: () => void;
  const liberada = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  await interceptarPost(page, async (route) => {
    await liberada;
    await route.continue();
  });

  await digitarEAnalisar(page, `olha ${URL_GOLPE}`);

  const andamento = page.getByRole("status", { name: "Andamento da análise" });
  await expect(andamento).toHaveAttribute("aria-busy", "true");
  const etapas = andamento.getByRole("listitem");
  await expect(etapas).toHaveCount(3);
  await expect(etapas.nth(0)).toContainText("Link encontrado");
  await expect(etapas.nth(0)).toContainText("(concluída)");
  await expect(etapas.nth(1)).toContainText("Verificação rápida no seu navegador");
  await expect(etapas.nth(1)).toContainText("(concluída)");
  await expect(etapas.nth(2)).toContainText("Análise completa");
  await expect(etapas.nth(2)).toContainText("(em andamento)");
  await expect(page.getByRole("button", { name: "Analisando…" })).toBeDisabled();
  await expect(page.getByRole("region", { name: "Resultado" })).toHaveCount(0);

  liberar();
  await expect(page.getByRole("region", { name: "Resultado" })).toBeVisible();
  await expect(andamento).toHaveCount(0);
});

test("AL-07: texto sem link mostra a mensagem do backend e não grava análise", async ({
  page,
  request,
}) => {
  const respostaPromessa = page.waitForResponse(
    (r) => r.url().endsWith("/api/analises") && r.request().method() === "POST",
  );
  await digitarEAnalisar(page, "oi, tudo bem? sem link nenhum aqui");
  const resposta = await respostaPromessa;
  expect(resposta.status()).toBe(400);
  expect(await resposta.json()).toEqual({
    erro: { codigo: "SEM_LINK", mensagem: "Não encontrei nenhum link para analisar." },
  });
  await expect(page.getByRole("alert")).toHaveText("Não encontrei nenhum link para analisar.");
  await expect(page.getByRole("region", { name: "Resultado" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tentar de novo" })).toHaveCount(0);
  // Nada foi gravado para este cliente. Que o LLM não é chamado, o teste de rota do backend prova.
  const clienteId = await page.evaluate(() => localStorage.getItem("link-guard:cliente-id"));
  const lista = await request.get(`${API}/api/analises`, {
    headers: { "X-Cliente-Id": clienteId ?? "" },
  });
  expect(await lista.json()).toEqual({ itens: [] });
});

test("AL-07: a API responde 400 SEM_LINK direto, sem gravar análise", async ({ request }) => {
  const clienteId = crypto.randomUUID();
  const cabecalhos = { "X-Cliente-Id": clienteId };
  const resposta = await request.post(`${API}/api/analises`, {
    headers: cabecalhos,
    data: { texto: "só texto, sem endereço" },
  });
  expect(resposta.status()).toBe(400);
  expect(await resposta.json()).toEqual({
    erro: { codigo: "SEM_LINK", mensagem: "Não encontrei nenhum link para analisar." },
  });
  const lista = await request.get(`${API}/api/analises`, { headers: cabecalhos });
  expect(await lista.json()).toEqual({ itens: [] });
});

test.describe("AL-10: falha na análise", () => {
  const TEXTO = `confira ${URL_GOLPE} agora`;

  async function falharUmaVez(page: Page, falha: (route: Route) => Promise<void>) {
    let chamadas = 0;
    await interceptarPost(page, async (route) => {
      chamadas += 1;
      if (chamadas === 1) await falha(route);
      else await route.continue();
    });
  }

  async function conferirRecuperacao(page: Page) {
    await expect(page.getByLabel("Mensagem recebida")).toHaveValue(TEXTO);
    const tentar = page.getByRole("button", { name: "Tentar de novo" });
    await expect(tentar).toBeEnabled();
    await tentar.click();
    const resultado = page.getByRole("region", { name: "Resultado" });
    await expect(resultado).toContainText("Golpe");
    await expect(page.getByRole("alert")).toHaveCount(0);
  }

  test("AL-10: 503 LLM_INDISPONIVEL mostra a mensagem, mantém o texto e permite tentar de novo", async ({
    page,
  }) => {
    const mensagem = "O serviço de análise está fora do ar agora. Tente de novo em instantes.";
    await falharUmaVez(page, erroApi(503, "LLM_INDISPONIVEL", mensagem));
    await digitarEAnalisar(page, TEXTO);
    await expect(page.getByRole("alert")).toHaveText(mensagem);
    await conferirRecuperacao(page);
  });

  test("AL-10: 503 BANCO_INDISPONIVEL oferece tentar de novo", async ({ page }) => {
    const mensagem = "Não consegui acessar o banco de dados agora. Tente de novo em instantes.";
    await falharUmaVez(page, erroApi(503, "BANCO_INDISPONIVEL", mensagem));
    await digitarEAnalisar(page, TEXTO);
    await expect(page.getByRole("alert")).toHaveText(mensagem);
    await conferirRecuperacao(page);
  });

  test("AL-10: 429 LIMITE_EXCEDIDO espera o Retry-After e depois permite tentar de novo", async ({
    page,
  }) => {
    const mensagem = "Você fez análises demais em pouco tempo. Aguarde um instante.";
    await falharUmaVez(page, erroApi(429, "LIMITE_EXCEDIDO", mensagem, { "Retry-After": "2" }));
    await digitarEAnalisar(page, TEXTO);
    await expect(page.getByRole("alert")).toHaveText(mensagem);
    await expect(page.getByRole("button", { name: /^Tentar de novo em \d+ s$/ })).toBeDisabled();
    await conferirRecuperacao(page);
  });

  test("AL-10: falha de rede mostra SEM_CONEXAO, mantém o texto e permite tentar de novo", async ({
    page,
  }) => {
    await falharUmaVez(page, (route) => route.abort("failed"));
    await digitarEAnalisar(page, TEXTO);
    await expect(page.getByRole("alert")).toContainText("Não conseguimos falar com o servidor");
    await conferirRecuperacao(page);
  });

  test("AL-10: 400 TEXTO_LONGO mostra a mensagem, mantém o texto e não oferece tentar de novo", async ({
    page,
  }) => {
    const mensagem = "A mensagem passa de 5.000 caracteres. Cole só a parte com o link.";
    await interceptarPost(page, erroApi(400, "TEXTO_LONGO", mensagem));
    await digitarEAnalisar(page, TEXTO);
    await expect(page.getByRole("alert")).toHaveText(mensagem);
    await expect(page.getByLabel("Mensagem recebida")).toHaveValue(TEXTO);
    await expect(page.getByRole("button", { name: /Tentar de novo/ })).toHaveCount(0);
  });

  test("AL-10: 400 SEM_LINK real não oferece tentar de novo e mantém o texto", async ({ page }) => {
    await digitarEAnalisar(page, "sem link");
    await expect(page.getByRole("alert")).toHaveText("Não encontrei nenhum link para analisar.");
    await expect(page.getByLabel("Mensagem recebida")).toHaveValue("sem link");
    await expect(page.getByRole("button", { name: /Tentar de novo/ })).toHaveCount(0);
  });
});
