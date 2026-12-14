import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { montarAnaliseIa } from "../src/popup/analise-ia";
import { ErroApi, type Analise, type ClienteIa } from "../src/api";

const URL_SUSPEITA = "https://banco-falso.xyz/login";

function analise(parcial: Partial<Analise["veredito"]> = {}): Analise {
  return {
    id: "a1",
    url_analisada: URL_SUSPEITA,
    veredito: {
      classificacao: "dangerous",
      confianca: 0.92,
      marca_imitada: "Banco do Brasil",
      motivos: ["Domínio recém-registrado", "Imita a página de login do banco"],
      recomendacao: "Não informe sua senha.",
      sinais_de_manipulacao: false,
      ...parcial,
    },
  };
}

function cliente(...respostas: Array<Analise | ErroApi>): ClienteIa & {
  analisarLink: ReturnType<typeof vi.fn>;
} {
  const analisarLink = vi.fn();
  for (const r of respostas) {
    if (r instanceof ErroApi) analisarLink.mockRejectedValueOnce(r);
    else analisarLink.mockResolvedValueOnce(r);
  }
  return { analisarLink };
}

function botao(raiz: HTMLElement, texto: RegExp): HTMLButtonElement | undefined {
  return Array.from(raiz.querySelectorAll("button")).find((b) => texto.test(b.textContent ?? ""));
}

async function esperarUmCiclo() {
  await vi.waitFor(() => Promise.resolve());
  await Promise.resolve();
}

let raiz: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.appendChild(raiz);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Analisar com IA no popup", () => {
  it("ADR-0001: antes do envio, mostra junto do botão que o link vai ao servidor e a uma IA externa", () => {
    const api = cliente(analise());
    montarAnaliseIa(raiz, URL_SUSPEITA, api);

    const aviso = raiz.querySelector(".ia-aviso");
    expect(aviso?.textContent).toMatch(/link inteiro é enviado ao servidor do Link Guard/);
    expect(aviso?.textContent).toMatch(/guarda o link e o resultado/);
    // O texto da análise some em 30 dias (API-11), mas o link fica em url_analisada: não prometer prazo.
    expect(aviso?.textContent).not.toMatch(/30 dias/);
    expect(aviso?.textContent).toMatch(/serviço de IA externo/);
    expect(aviso?.textContent).toMatch(/dados pessoais/);

    const analisar = botao(raiz, /Analisar com IA/)!;
    expect(analisar.getAttribute("aria-describedby")).toBe(aviso?.id);
    expect(api.analisarLink).not.toHaveBeenCalled();
  });

  it("ADR-0001: ao lado do aviso, link visível para os detalhes de privacidade, em nova aba", () => {
    montarAnaliseIa(raiz, URL_SUSPEITA, cliente(analise()));

    const link = raiz.querySelector<HTMLAnchorElement>(".ia-aviso a");
    expect(link?.textContent).toBe("Detalhes de privacidade");
    expect(link?.href).toBe(
      "https://github.com/iingridliveira/link-guard/blob/main/docs/PRIVACIDADE.md",
    );
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toBe("noopener noreferrer");
  });

  it("mostra o botão e, ao clicar, envia o link e exibe o veredito com rótulo, motivos e recomendação", async () => {
    const api = cliente(analise());
    montarAnaliseIa(raiz, URL_SUSPEITA, api);

    botao(raiz, /Analisar com IA/)!.click();
    expect(api.analisarLink).toHaveBeenCalledWith(URL_SUSPEITA);
    expect(raiz.textContent).toContain("Analisando");

    await vi.waitFor(() => expect(raiz.textContent).toContain("Golpe"));
    expect(raiz.textContent).toContain("Banco do Brasil");
    expect(raiz.textContent).toContain("Domínio recém-registrado");
    expect(raiz.textContent).toContain("Não informe sua senha.");
    expect(botao(raiz, /Analisar com IA/)).toBeUndefined();
  });

  it("API-09: texto do agente aparece como texto literal, nunca como HTML", async () => {
    const ataque = '<img src=x onerror="window.__xss=1">';
    const api = cliente(
      analise({ marca_imitada: ataque, motivos: [ataque], recomendacao: ataque }),
    );
    montarAnaliseIa(raiz, URL_SUSPEITA, api);

    botao(raiz, /Analisar com IA/)!.click();
    await vi.waitFor(() => expect(raiz.textContent).toContain(ataque));

    expect(raiz.querySelector("img")).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it("API-08: em 503 LLM_INDISPONIVEL mostra a mensagem e 'Tentar de novo', que refaz a análise", async () => {
    const api = cliente(
      new ErroApi(503, "LLM_INDISPONIVEL", "A análise por IA está fora do ar agora."),
      analise({ classificacao: "suspicious" }),
    );
    montarAnaliseIa(raiz, URL_SUSPEITA, api);

    botao(raiz, /Analisar com IA/)!.click();
    await vi.waitFor(() =>
      expect(raiz.querySelector('[role="alert"]')?.textContent).toBe(
        "A análise por IA está fora do ar agora.",
      ),
    );

    botao(raiz, /Tentar de novo/)!.click();
    expect(api.analisarLink).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(raiz.textContent).toContain("Suspeito"));
    expect(raiz.querySelector('[role="alert"]')).toBeNull();
  });

  it("API-08: em SEM_CONEXAO também oferece 'Tentar de novo'", async () => {
    const api = cliente(new ErroApi(0, "SEM_CONEXAO", "Sem conexão."));
    montarAnaliseIa(raiz, URL_SUSPEITA, api);

    botao(raiz, /Analisar com IA/)!.click();
    await vi.waitFor(() => expect(botao(raiz, /Tentar de novo/)).toBeDefined());
  });

  it("API-08: em 400 SEM_LINK e 500 ERRO_INTERNO mostra a mensagem sem 'Tentar de novo'", async () => {
    for (const erro of [
      new ErroApi(400, "SEM_LINK", "Não achamos nenhum link."),
      new ErroApi(500, "ERRO_INTERNO", "Algo deu errado."),
    ]) {
      raiz.innerHTML = "";
      montarAnaliseIa(raiz, URL_SUSPEITA, cliente(erro));

      botao(raiz, /Analisar com IA/)!.click();
      await vi.waitFor(() =>
        expect(raiz.querySelector('[role="alert"]')?.textContent).toBe(erro.mensagem),
      );
      expect(botao(raiz, /Tentar de novo/), erro.codigo).toBeUndefined();
    }
  });

  it("API-08: em 429 LIMITE_EXCEDIDO o 'Tentar de novo' espera o Retry-After", async () => {
    vi.useFakeTimers();
    const api = cliente(new ErroApi(429, "LIMITE_EXCEDIDO", "Muitas análises.", 3), analise());
    montarAnaliseIa(raiz, URL_SUSPEITA, api);

    botao(raiz, /Analisar com IA/)!.click();
    await esperarUmCiclo();

    const tentar = botao(raiz, /Tentar de novo/)!;
    expect(tentar.disabled).toBe(true);
    expect(tentar.textContent).toBe("Tentar de novo em 3 s");

    await vi.advanceTimersByTimeAsync(1000);
    expect(tentar.textContent).toBe("Tentar de novo em 2 s");

    await vi.advanceTimersByTimeAsync(2000);
    expect(tentar.disabled).toBe(false);
    expect(tentar.textContent).toBe("Tentar de novo");
  });

  it("enquanto analisa, não deixa disparar outra análise do mesmo link", async () => {
    let resolver: (a: Analise) => void = () => {};
    const api: ClienteIa = {
      analisarLink: vi.fn(() => new Promise<Analise>((r) => (resolver = r))),
    };
    montarAnaliseIa(raiz, URL_SUSPEITA, api);

    botao(raiz, /Analisar com IA/)!.click();
    expect(botao(raiz, /Analisar com IA/)).toBeUndefined();
    expect(raiz.querySelector('[aria-busy="true"]')).not.toBeNull();

    resolver(analise());
    await vi.waitFor(() => expect(raiz.querySelector('[aria-busy="true"]')).toBeNull());
    expect(api.analisarLink).toHaveBeenCalledTimes(1);
  });
});
