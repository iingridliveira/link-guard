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
      expect(await quadroDaCena(page)).toEqual(INICIAL);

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

  await page.getByRole("link", { name: "Histórico" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Detalhes de privacidade" })).toBeFocused();
});
