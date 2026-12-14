import { describe, it, expect, vi, beforeEach } from "vitest";
import { ErroApi, type Analise } from "../src/api";
import { criarClienteViaServiceWorker, PEDIDO_ANALISE_IA } from "../src/mensagens-ia";

// __LINK_GUARD_API_URL__ vem do vitest.config.ts (https://api.teste).

const URL_SUSPEITA = "https://banco-falso.xyz/login";
const ID_SALVO = "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60";

const analise: Analise = {
  id: "a1",
  url_analisada: URL_SUSPEITA,
  veredito: {
    classificacao: "dangerous",
    confianca: 0.9,
    marca_imitada: null,
    motivos: ["Domínio imita um banco"],
    recomendacao: "Não clique.",
    sinais_de_manipulacao: false,
  },
};

type Ouvinte = (
  mensagem: unknown,
  remetente: { id?: string; tab?: { id: number } },
  responder: (resposta: unknown) => void,
) => boolean | void;

let ouvinte: Ouvinte;
let armazenado: Record<string, string>;

async function carregarServiceWorker() {
  vi.resetModules();
  armazenado = { "link-guard:cliente-id": ID_SALVO };
  vi.stubGlobal("chrome", {
    runtime: {
      id: "id-da-extensao",
      onMessage: { addListener: (fn: Ouvinte) => (ouvinte = fn) },
    },
    action: { setBadgeText: vi.fn(), setBadgeBackgroundColor: vi.fn() },
    storage: {
      local: {
        get: vi.fn(async (chave: string) =>
          chave in armazenado ? { [chave]: armazenado[chave] } : {},
        ),
        set: vi.fn(async (itens: Record<string, string>) => Object.assign(armazenado, itens)),
      },
    },
  });
  await import("../src/background");
}

function pedir(mensagem: unknown, remetente: { id?: string } = { id: "id-da-extensao" }) {
  const estado: { assincrono?: boolean | void } = {};
  return new Promise<{ resposta: unknown; assincrono: boolean | void }>((resolve) => {
    const responder = (resposta: unknown) => resolve({ resposta, assincrono: estado.assincrono });
    estado.assincrono = ouvinte(mensagem, remetente, responder);
  });
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("ADR-0003: só o service worker fala com a API", () => {
  it("API-05: o fetch sai do service worker com a URL como `texto` e o X-Cliente-Id do chrome.storage.local", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(analise), { status: 201 }));
    vi.stubGlobal("fetch", fetchFn);
    await carregarServiceWorker();

    const { resposta, assincrono } = await pedir({ type: PEDIDO_ANALISE_IA, url: URL_SUSPEITA });

    expect(assincrono).toBe(true);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.teste/api/analises");
    expect(JSON.parse(init.body as string)).toEqual({ texto: URL_SUSPEITA });
    expect(init.headers).toMatchObject({ "X-Cliente-Id": ID_SALVO });
    expect(resposta).toEqual({ ok: true, analise });
  });

  it("API-08: erro da API volta ao popup com código, mensagem e Retry-After", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ erro: { codigo: "LIMITE_EXCEDIDO", mensagem: "Muitas análises." } }),
            { status: 429, headers: { "Retry-After": "12" } },
          ),
      ),
    );
    await carregarServiceWorker();

    const { resposta } = await pedir({ type: PEDIDO_ANALISE_IA, url: URL_SUSPEITA });

    expect(resposta).toEqual({
      ok: false,
      erro: {
        status: 429,
        codigo: "LIMITE_EXCEDIDO",
        mensagem: "Muitas análises.",
        retryAfterSegundos: 12,
      },
    });
  });

  it("ignora pedido de outra extensão e pedido sem URL em texto", async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);
    await carregarServiceWorker();

    expect(
      ouvinte({ type: PEDIDO_ANALISE_IA, url: URL_SUSPEITA }, { id: "outra" }, vi.fn()),
    ).toBeFalsy();
    expect(
      ouvinte({ type: PEDIDO_ANALISE_IA, url: 42 }, { id: "id-da-extensao" }, vi.fn()),
    ).toBeFalsy();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("cliente do popup (por mensagem)", () => {
  it("ADR-0003: o popup pede por mensagem e não faz fetch", async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);
    const enviar = vi.fn(async () => ({ ok: true, analise }));

    const resultado = await criarClienteViaServiceWorker(enviar).analisarLink(URL_SUSPEITA);

    expect(enviar).toHaveBeenCalledWith({ type: PEDIDO_ANALISE_IA, url: URL_SUSPEITA });
    expect(resultado).toEqual(analise);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("API-08: a resposta de erro vira ErroApi com Retry-After", async () => {
    const enviar = vi.fn(async () => ({
      ok: false,
      erro: {
        status: 503,
        codigo: "LLM_INDISPONIVEL",
        mensagem: "Fora do ar.",
        retryAfterSegundos: null,
      },
    }));

    const erro = await criarClienteViaServiceWorker(enviar)
      .analisarLink(URL_SUSPEITA)
      .catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro).toMatchObject({
      status: 503,
      codigo: "LLM_INDISPONIVEL",
      mensagem: "Fora do ar.",
    });
  });

  it("resposta fora do formato ou service worker indisponível vira ERRO_INTERNO", async () => {
    await expect(
      criarClienteViaServiceWorker(async () => undefined).analisarLink(URL_SUSPEITA),
    ).rejects.toMatchObject({ codigo: "ERRO_INTERNO" });
    await expect(
      criarClienteViaServiceWorker(async () => {
        throw new Error("Receiving end does not exist.");
      }).analisarLink(URL_SUSPEITA),
    ).rejects.toMatchObject({ codigo: "ERRO_INTERNO" });
  });
});
