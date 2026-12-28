/**
 * AL-12: o que fazer depois de cair num golpe. Conteúdo fixo do site: funciona com a API fora do ar e não
 * pede nenhum dado. As regras do MED vêm do Banco Central; ao mudar o texto, confira as fontes do fim da página.
 */
export function TelaAjuda() {
  return (
    <div className="ajuda-golpe">
      <h1 tabIndex={-1}>Já caí no golpe. E agora?</h1>
      <p className="subtitulo">
        Aja rápido e não se culpe: golpes são feitos para enganar. Escolha o que aconteceu.
      </p>
      <nav aria-label="O que aconteceu">
        <ul className="ajuda-golpe__atalhos">
          {SITUACOES.map(({ id, titulo }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => {
                  // Botão, e não link com #: o endereço depois do # é a rota do site.
                  const alvo = document.getElementById(id);
                  alvo?.focus();
                  alvo?.scrollIntoView?.({ block: "start" });
                }}
              >
                {titulo}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {SITUACOES.map(({ id, titulo, passos }) => (
        <section key={id} className="ajuda-golpe__caso" aria-labelledby={id}>
          <h2 id={id} tabIndex={-1}>
            {titulo}
          </h2>
          <ol>
            {passos.map((passo) => (
              <li key={passo}>{passo}</li>
            ))}
          </ol>
        </section>
      ))}

      <p>Desconfie de quem aparecer prometendo recuperar seu dinheiro: costuma ser outro golpe.</p>
      <h2>Fontes</h2>
      <ul>
        <li>
          <a
            href="https://www.bcb.gov.br/estabilidadefinanceira/pix-seguranca"
            target="_blank"
            rel="noopener noreferrer"
          >
            Banco Central: segurança no Pix
          </a>
        </li>
        <li>
          <a href="https://cartilha.cert.br/fasciculos/" target="_blank" rel="noopener noreferrer">
            CERT.br: cartilha de segurança
          </a>
        </li>
      </ul>
    </div>
  );
}

const SITUACOES = [
  {
    id: "fiz-um-pix",
    titulo: "Fiz um Pix",
    passos: [
      "Abra agora o aplicativo do seu banco, ache o Pix no extrato e conteste a transação.",
      "Diga que foi golpe e peça a devolução pelo MED, o Mecanismo Especial de Devolução.",
      "O prazo é de até 80 dias, mas quanto antes, maior a chance. A devolução não é garantida.",
      "Guarde a conversa e o comprovante e registre um boletim de ocorrência.",
      "Se o banco não resolver, reclame no Banco Central. O telefone é 145.",
    ],
  },
  {
    id: "passei-senha-ou-codigo",
    titulo: "Passei senha ou código",
    passos: [
      "Abra o serviço oficial, de preferência em outro aparelho, e troque a senha.",
      "Encerre as sessões que você não reconhece e ligue a verificação em duas etapas.",
      "Troque também nos outros lugares em que você usa a mesma senha.",
      "Se for senha de banco, fale com o banco agora, pelo aplicativo ou pelo número do cartão.",
    ],
  },
  {
    id: "passei-o-cartao",
    titulo: "Passei os dados do cartão",
    passos: [
      "Bloqueie o cartão no aplicativo do banco e peça outro.",
      "Confira a fatura e conteste as compras que você não fez. O MED não vale para cartão.",
    ],
  },
  {
    id: "instalei-um-aplicativo",
    titulo: "Instalei um aplicativo",
    passos: [
      "Desligue o Wi-Fi e os dados móveis do aparelho.",
      "Use outro aparelho para avisar seu banco e trocar suas senhas.",
      "Remova o aplicativo. Se não conseguir, procure uma assistência de confiança.",
    ],
  },
  {
    id: "so-cliquei",
    titulo: "Só cliquei no link",
    passos: [
      "Feche a página. Não informe dados nem instale nada.",
      "Se algum arquivo foi baixado, apague sem abrir.",
      "Se você chegou a digitar algo, siga os passos de senha ou de cartão.",
    ],
  },
];
