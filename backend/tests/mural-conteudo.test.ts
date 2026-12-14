import { describe, expect, it } from "vitest";
import { MARCAS } from "@link-guard/analyzer";
import {
  AVISO_PADRAO,
  AVISOS_FIXOS,
  NOMES_MARCAS,
  PLATAFORMAS_NAO_PUBLICAVEIS,
  contemDadosPessoais,
  dominioPermitidoNoMural,
  dominioRegistravel,
  marcaDoCatalogo,
} from "../src/mural-conteudo.js";

describe("MU-04: domínio registrável", () => {
  it("MU-04: reduz a host registrável, sem subdomínio, credenciais, porta, path ou query", () => {
    expect(dominioRegistravel("https://user:pw@sub.banco-falso.com.br:8443/a/b?q=1#x")).toBe(
      "banco-falso.com.br",
    );
    expect(dominioRegistravel("http://WWW.Banco-Falso.TOP./")).toBe("banco-falso.top");
    expect(dominioRegistravel("https://golpe51.com.br/x")).toBe("golpe51.com.br");
    expect(dominioRegistravel("https://banco-2026.com.br/x")).toBe("banco-2026.com.br");
  });

  it.each([
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://192.168.0.10/login",
    "http://10.0.0.1:8080",
    "http://localhost/",
    "http://localhost:3000/",
    "http://intranet.local/",
    "http://impressora.lan/",
    "http://banco-falso.example/",
    "https://com.br/",
    "https://co.uk/",
    "https://br/",
    "ftp://banco-falso.com.br/",
    "javascript:alert(1)",
    "não é url",
    "",
  ])("MU-04: recusa %s", (entrada) => {
    expect(dominioRegistravel(entrada)).toBeNull();
  });

  it.each([
    "https://1234567.com.br/",
    "https://cpf12345678909.com/",
    "https://123-456-789-09.com.br/login",
    "https://tel-11-91234-5678.com/",
    "https://suporte-91234-5678.com.br/",
  ])("MU-03: recusa domínio com sequência longa de dígitos (inclusive com hífens): %s", (url) => {
    expect(dominioRegistravel(url)).toBeNull();
  });

  it.each([
    "https://meu.github.io/x",
    "https://golpe.netlify.app/login",
    "https://golpe.vercel.app/",
    "https://golpe.pages.dev/",
    "https://golpe.blogspot.com/",
    "https://golpe.herokuapp.com/",
    "https://golpe.web.app/",
    "https://golpe.firebaseapp.com/",
  ])("MU-03/MU-04: recusa sufixo privado da PSL: %s", (url) => {
    expect(dominioRegistravel(url)).toBeNull();
  });

  it("MU-04: recusa todos os domínios oficiais do catálogo, inclusive multinível (original e reduzido)", () => {
    const todosOficiais = MARCAS.flatMap((m) => m.dominios);
    expect(todosOficiais.length).toBeGreaterThan(0);
    expect(todosOficiais).toContain("pagseguro.uol.com.br");
    for (const oficial of todosOficiais) {
      expect(dominioRegistravel(`https://${oficial}/`), oficial).toBeNull();
      expect(dominioRegistravel(`https://www.${oficial}/login`), `www.${oficial}`).toBeNull();
      expect(dominioRegistravel(`https://sub.${oficial}/`), `sub.${oficial}`).toBeNull();
      expect(dominioPermitidoNoMural(oficial), `politica:${oficial}`).toBe(false);
    }
  });

  it("MU-04: recusa plataformas de hospedagem compartilhada e encurtadores conhecidos", () => {
    expect(PLATAFORMAS_NAO_PUBLICAVEIS.size).toBeGreaterThan(0);
    for (const plataforma of PLATAFORMAS_NAO_PUBLICAVEIS) {
      expect(dominioRegistravel(`https://${plataforma}/golpe`), plataforma).toBeNull();
      expect(dominioRegistravel(`https://sub.${plataforma}/x`), `sub.${plataforma}`).toBeNull();
      expect(dominioPermitidoNoMural(plataforma), `politica:${plataforma}`).toBe(false);
    }
  });

  it.each(["weebly.com", "wordpress.com", "000webhostapp.com"])(
    "MU-04: recusa plataforma de hospedagem gratuita %s e seus subdomínios",
    (plataforma) => {
      expect(PLATAFORMAS_NAO_PUBLICAVEIS.has(plataforma)).toBe(true);
      expect(dominioRegistravel(`https://${plataforma}/login`)).toBeNull();
      expect(dominioRegistravel(`https://golpe.${plataforma}/login`)).toBeNull();
      expect(dominioRegistravel(`https://a.b.${plataforma}/x`)).toBeNull();
      expect(dominioPermitidoNoMural(plataforma)).toBe(false);
    },
  );

  it("MU-03/MU-04: dominioPermitidoNoMural valida host registrável contra a mesma política defensiva", () => {
    expect(dominioPermitidoNoMural("banco-falso.com.br")).toBe(true);
    expect(dominioPermitidoNoMural("sub.banco-falso.com.br")).toBe(false);
    expect(dominioPermitidoNoMural("meu.github.io")).toBe(false);
    expect(dominioPermitidoNoMural("123-456-789-09.com.br")).toBe(false);
    expect(dominioPermitidoNoMural("banco-falso.example")).toBe(false);
    expect(dominioPermitidoNoMural("bit.ly")).toBe(false);
    expect(dominioPermitidoNoMural("pagseguro.uol.com.br")).toBe(false);
  });
});

describe("MU-04: marca só do catálogo", () => {
  it("MU-04: nome exato do catálogo passa; o resto vira null", () => {
    const nome = MARCAS[0]?.nome ?? "";
    expect(NOMES_MARCAS.has(nome)).toBe(true);
    expect(marcaDoCatalogo(nome)).toBe(nome);
    expect(marcaDoCatalogo(`${nome} `)).toBeNull();
    expect(marcaDoCatalogo("Marca Inventada 11 91234-5678")).toBeNull();
    expect(marcaDoCatalogo("a@b.com")).toBeNull();
    expect(marcaDoCatalogo(null)).toBeNull();
  });
});

describe("MU-03: dados pessoais", () => {
  it.each([
    "fale com fulano@example.com",
    "CPF 123.456.789-09",
    "cpf 12345678909",
    "ligue (11) 91234-5678",
    "whats +55 11 91234-5678",
    "11912345678",
    "veja https://banco-falso.example/x",
    "veja www.banco-falso.com.br",
    "http://x",
  ])("MU-03: detecta %s", (t) => {
    expect(contemDadosPessoais(t)).toBe(true);
  });

  it("MU-03: o aviso fixo é limpo e é o único permitido", () => {
    expect(contemDadosPessoais(AVISO_PADRAO)).toBe(false);
    expect(AVISOS_FIXOS.has(AVISO_PADRAO)).toBe(true);
    expect(AVISOS_FIXOS.size).toBe(1);
    expect(AVISO_PADRAO.length).toBeLessThanOrEqual(200);
  });
});
