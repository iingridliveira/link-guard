import type { Tool } from "../tipos.js";
import { analisarUrl } from "./analisar_url.js";
import { buscarMarca } from "./buscar_marca.js";
import { consultarCertificados } from "./consultar_certificados.js";
import { consultarRegistro } from "./consultar_registro.js";
import { lerPagina } from "./ler_pagina.js";
import { registrarVeredito } from "./registrar_veredito.js";

/** Tools para `OpcoesAgente.tools`: o loop acrescenta `registrar_veredito` sozinho (nome reservado). */
export const toolsDoAgente: Tool[] = [
  analisarUrl as Tool,
  buscarMarca as Tool,
  consultarRegistro as Tool,
  consultarCertificados as Tool,
  lerPagina as Tool,
];

/** Todas as tools locais, inclusive a final. */
export const toolsLocais: Tool[] = [...toolsDoAgente, registrarVeredito as Tool];
