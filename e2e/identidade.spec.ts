import { expect, test, type Page } from "@playwright/test";

// I8a: primeira tela com a identidade do MIV. A cena é o fundo decorativo da abertura;
// o formulário fica por cima, num painel sólido, e é a primeira coisa da página.

type Quadro = { tracado: number; cor: number; relevo: number };

async function quadroDaCena(page: Page): Promise<Quadro> {
  return page.locator(".cena").evaluate((el) => {
    const estilo = getComputedStyle(el);
    const ler = (nome: string) => Number(estilo.getPropertyValue(nome));
    return { tracado: ler("--tracado"), cor: ler("--cor"), relevo: ler("--relevo") };
  });
}

const INICIAL: Quadro = { tracado: 0.65, cor: 0, relevo: 0 };
const FINAL: Quadro = { tracado: 0, cor: 1, relevo: 1 };

async function rolarAte(page: Page, y: number) {
  await page.evaluate((destino) => window.scrollTo(0, destino), y);
}

for (const [nome, viewport] of [
  ["celular (360 px)", { width: 360, height: 740 }],
  ["desktop (1280 px)", { width: 1280, height: 800 }],
] as const) {
  test.describe(nome, () => {
    test.use({ viewport });

    test("I8a: formulário visível desde o início, sem rolagem horizontal", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByLabel("Mensagem recebida")).toBeInViewport();
      await expect(page.getByRole("link", { name: "Detalhes de privacidade" })).toBeInViewport();

      const larguras = await page.evaluate(() => ({
        documento: document.documentElement.scrollWidth,
        janela: window.innerWidth,
      }));
      expect(larguras.documento).toBeLessThanOrEqual(larguras.janela);

      // O chão da cena fica abaixo do painel do formulário, nunca atrás dele.
      const painel = await page.locator(".abertura__ferramenta").boundingBox();
      const chao = await page.locator(".cena__chao").boundingBox();
      expect(painel && chao && chao.y >= painel.y + painel.height - 1).toBe(true);
    });

    test("I8a: traços → cor → relevo ao descer, e de volta aos traços ao subir", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(page.getByLabel("Mensagem recebida")).toBeVisible();
      // A cena se recalcula quando a página termina de montar (CSS, fontes): espera assentar.
      await expect.poll(() => quadroDaCena(page)).toEqual(INICIAL);

      const maximo = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight,
      );
      // Faixa maior que a antiga (~240 px no celular): a sequência ainda não terminou aos 240 px.
      const chaoTopo = await page
        .locator(".cena__chao")
        .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
      const inicio = Math.max(0, chaoTopo - viewport.height);
      await rolarAte(page, inicio + 240);
      await expect.poll(async () => (await quadroDaCena(page)).relevo).toBe(0);

      await rolarAte(page, maximo);
      await expect.poll(() => quadroDaCena(page)).toEqual(FINAL);

      await rolarAte(page, 0);
      await expect.poll(() => quadroDaCena(page)).toEqual(INICIAL);
    });
  });
}

test.describe("movimento reduzido", () => {
  test.use({ reducedMotion: "reduce" });

  test("I8a: mostra o quadro final parado, sem precisar rolar", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("Mensagem recebida")).toBeVisible();
    expect(await quadroDaCena(page)).toEqual(FINAL);
  });
});

test("I8a: Tab sai da barra direto para o formulário, sem passar pela cena", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("Mensagem recebida")).toBeVisible();
  const focaveisNaCena = await page
    .locator(".cena")
    .evaluate((el) => el.querySelectorAll("a, button, input, textarea, [tabindex]").length);
  expect(focaveisNaCena).toBe(0);

  await page.getByRole("link", { name: "Já caí no golpe" }).focus(); // último item da barra
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Detalhes de privacidade" })).toBeFocused();
});

// I8b: Histórico e Detalhe com a identidade, sem rolagem horizontal no celular mesmo com link comprido.
test.describe("Histórico e Detalhe no celular (360 px)", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  // Os mesmos textos de web/src/componentes/rotulos.ts (specs/api.md, "Tipos").
  const ROTULOS = [
    "Golpe",
    "Suspeito",
    "Parece seguro",
    "Não deu para concluir",
    "Pedido recusado",
  ];

  const LINK_COMPRIDO =
    "https://atualizacao-cadastral-banco-seguro.example/regularize/conta/agora/" + "a".repeat(120);

  async function semRolagemHorizontal(page: Page) {
    const larguras = await page.evaluate(() => ({
      documento: document.documentElement.scrollWidth,
      janela: window.innerWidth,
    }));
    expect(larguras.documento).toBeLessThanOrEqual(larguras.janela);
  }

  test("I8b: lista e detalhe cabem na tela, com o selo do veredito em texto", async ({ page }) => {
    await page.goto("/#/");
    await page.getByLabel("Mensagem recebida").fill(`Seu Pix foi bloqueado: ${LINK_COMPRIDO}`);
    await page.getByRole("button", { name: "Analisar" }).click();
    const resultado = page.getByRole("region", { name: "Resultado" });
    await expect(resultado).toBeVisible();
    await semRolagemHorizontal(page);
    // O rótulo do veredito que a tela de análise mostrou (ex.: "Golpe", "Parece seguro").
    const rotulo = (await resultado.locator(".veredito__selo strong").textContent())?.trim() ?? "";
    expect(ROTULOS).toContain(rotulo);

    await page.getByRole("link", { name: "Histórico" }).click();
    const item = page.getByRole("listitem").filter({ hasText: LINK_COMPRIDO });
    await expect(item).toBeVisible();
    // O selo traz o rótulo em texto e, à parte, o ícone (decorativo): a cor nunca é o único sinal.
    const selo = item.locator(".historico__selo");
    await expect(selo).toContainText(rotulo);
    const icone = selo.locator("[aria-hidden='true']");
    await expect(icone).toBeVisible();
    await expect(icone).not.toHaveText("");
    await semRolagemHorizontal(page);

    await item.getByRole("link").click();
    await expect(page.getByRole("heading", { level: 1, name: "Detalhe da análise" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Resultado" })).toBeVisible();
    await semRolagemHorizontal(page);

    await page.getByRole("button", { name: "Apagar análise" }).click();
    await expect(page.getByRole("button", { name: "Sim, apagar" })).toBeFocused();
    await semRolagemHorizontal(page);
  });
});
