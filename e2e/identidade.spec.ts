import { expect, test, type Page } from "@playwright/test";

// I8a: primeira tela com a identidade do MIV. A cena é decorativa; a análise vem primeiro.

async function revelarDaCena(page: Page): Promise<number> {
  return page
    .locator(".cena")
    .evaluate((el) => Number(getComputedStyle(el).getPropertyValue("--revelar")));
}

test.describe("celular (360 px)", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("I8a: sem rolagem horizontal e com a análise antes da cena", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("Mensagem recebida")).toBeVisible();
    await expect(page.getByRole("link", { name: "Detalhes de privacidade" })).toBeVisible();

    const larguras = await page.evaluate(() => ({
      documento: document.documentElement.scrollWidth,
      janela: window.innerWidth,
    }));
    expect(larguras.documento).toBeLessThanOrEqual(larguras.janela);

    const campo = await page.getByLabel("Mensagem recebida").boundingBox();
    const cena = await page.locator(".cena").boundingBox();
    expect(campo && cena && cena.y > campo.y).toBe(true);
  });

  test("I8a: a cena começa em traços, ganha cor ao rolar e volta aos traços ao subir", async ({
    page,
  }) => {
    await page.goto("/");
    expect(await revelarDaCena(page)).toBe(0);

    await page.locator(".cena").scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => revelarDaCena(page)).toBe(1);

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => revelarDaCena(page)).toBe(0);
  });
});

test.describe("movimento reduzido", () => {
  test.use({ reducedMotion: "reduce" });

  test("I8a: mostra o quadro final parado, sem precisar rolar", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("Mensagem recebida")).toBeVisible();
    expect(await revelarDaCena(page)).toBe(1);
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
