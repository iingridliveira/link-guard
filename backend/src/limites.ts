import { ErroApi } from "./erros.js";

// API-07: 10 análises por minuto por X-Cliente-Id. API-10: por IP e teto diário (todos os clientes).
export const LIMITE_POR_CLIENTE_MIN = 10;
const JANELA_MS = 60_000;
const DIA_MS = 24 * 3600 * 1000;

export interface OpcoesLimitador {
  limitePorClienteMin?: number;
  limitePorIpMin: number;
  tetoDiario: number;
  /** Quantas análises foram criadas (todos os clientes) desde o instante dado; vem do banco. */
  contarDoDia: (desde: Date) => Promise<number>;
  /** Relógio injetável (ms desde a época), para testes sem esperar tempo real. */
  agora?: () => number;
}

export interface Limitador {
  /** Registra um pedido de análise; lança 429 LIMITE_EXCEDIDO com Retry-After se passar de algum limite. */
  verificar(clienteId: string, ip: string): Promise<void>;
}

function limitar(segundos: number): never {
  throw new ErroApi(429, "LIMITE_EXCEDIDO", {
    "Retry-After": String(Math.max(1, Math.ceil(segundos))),
  });
}

/** Janela deslizante de 1 min: guarda os instantes dos pedidos aceitos por chave. */
class JanelaPorChave {
  private readonly mapa = new Map<string, number[]>();

  constructor(private readonly limite: number) {}

  /** Segundos até liberar, ou 0 se cabe mais um pedido agora. */
  espera(chave: string, agora: number): number {
    const lista = this.podar(chave, agora);
    if (lista.length < this.limite) return 0;
    const maisAntigo = lista[0] ?? agora;
    return (maisAntigo + JANELA_MS - agora) / 1000;
  }

  registrar(chave: string, agora: number): void {
    const lista = this.mapa.get(chave) ?? [];
    lista.push(agora);
    this.mapa.set(chave, lista);
  }

  /** Remove chaves sem pedidos na janela, para o mapa não crescer sem fim. */
  varrer(agora: number): void {
    for (const chave of this.mapa.keys()) this.podar(chave, agora);
  }

  private podar(chave: string, agora: number): number[] {
    const lista = this.mapa.get(chave);
    if (!lista) return [];
    const corte = agora - JANELA_MS;
    const i = lista.findIndex((t) => t > corte);
    const viva = i === -1 ? [] : lista.slice(i);
    if (viva.length === 0) this.mapa.delete(chave);
    else if (viva.length !== lista.length) this.mapa.set(chave, viva);
    return viva;
  }
}

export function criarLimitador(opcoes: OpcoesLimitador): Limitador {
  const agoraFn = opcoes.agora ?? Date.now;
  const porCliente = new JanelaPorChave(opcoes.limitePorClienteMin ?? LIMITE_POR_CLIENTE_MIN);
  const porIp = new JanelaPorChave(opcoes.limitePorIpMin);
  let ultimaVarredura = agoraFn();

  return {
    async verificar(clienteId, ip) {
      const agora = agoraFn();

      if (agora - ultimaVarredura >= JANELA_MS) {
        ultimaVarredura = agora;
        porCliente.varrer(agora);
        porIp.varrer(agora);
      }

      // Limites em memória primeiro: barato, e quem estoura não gera consulta ao banco.
      // Confere os dois antes de registrar: pedido recusado não consome nenhum contador.
      const esperaCliente = porCliente.espera(clienteId, agora);
      if (esperaCliente > 0) limitar(esperaCliente);
      const esperaIp = porIp.espera(ip, agora);
      if (esperaIp > 0) limitar(esperaIp);

      // Teto diário: análises gravadas desde 00:00 UTC, contadas no banco (sobrevive a reinício).
      const dia = Math.floor(agora / DIA_MS);
      if ((await opcoes.contarDoDia(new Date(dia * DIA_MS))) >= opcoes.tetoDiario) {
        limitar(((dia + 1) * DIA_MS - agoraFn()) / 1000);
      }

      porCliente.registrar(clienteId, agora);
      porIp.registrar(ip, agora);
    },
  };
}
