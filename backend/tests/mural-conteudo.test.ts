import { describe, expect, it } from "vitest";
import { MARCAS } from "@link-guard/analyzer";
import {
  AVISO_PADRAO,
  AVISOS_FIXOS,
  NOMES_MARCAS,
  contemDadosPessoais,
  dominioRegistravel,
  marcaDoCatalogo,
} from "../src/mural-conteudo.js";

describe("MU-04: domínio registrável", () => {
  it("MU-04: reduz a host registrável, sem subdomínio, credenciais, porta, path ou query", () => {
    expect(dominioRegistravel("https://user:pw@sub.banco-falso.com.br:8443/a/b?q=1#x")).toBe(
      "banco-falso.com.br",
    );
    expect(dominioRegistravel("http://WWW.Banco-Falso.TOP./")).toBe("banco-falso.top");
    expect(dominioRegistravel("https://meu.github.io/x")).toBe("meu.github.io");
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

  it("MU-04: recusa domínio oficial de marca do catálogo (não difamar o site verdadeiro)", () => {
    const oficial = MARCAS[0]?.dominios[0] ?? "";
    expect(oficial).not.toBe("");
    expect(dominioRegistravel(`https://www.${oficial}/`)).toBeNull();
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
