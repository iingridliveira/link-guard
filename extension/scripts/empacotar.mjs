// Gera extension/link-guard-extensao.zip a partir de extension/dist, com manifest.json na raiz do ZIP.
// Sem dependências: ZIP com deflate do zlib do Node (Node 22+).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

const origem = "dist";
const destino = "link-guard-extensao.zip";

if (!existsSync(join(origem, "manifest.json"))) {
  console.error("dist/manifest.json não existe. Rode antes: npm run build:prod -w extension");
  process.exit(1);
}

/** @param {string} dir @returns {string[]} */
function listar(dir) {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    return statSync(caminho).isDirectory() ? listar(caminho) : [caminho];
  });
}

const locais = [];
const central = [];
let deslocamento = 0;

for (const arquivo of listar(origem).sort()) {
  const nome = Buffer.from(relative(origem, arquivo).split(sep).join("/"), "utf8");
  const dados = readFileSync(arquivo);
  const comprimido = deflateRawSync(dados);
  const crc = crc32(dados);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // versão necessária
  local.writeUInt16LE(0x0800, 6); // nomes em UTF-8
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt32LE(0, 10); // hora/data
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(comprimido.length, 18);
  local.writeUInt32LE(dados.length, 22);
  local.writeUInt16LE(nome.length, 26);
  local.writeUInt16LE(0, 28);
  locais.push(local, nome, comprimido);

  const cabecalho = Buffer.alloc(46);
  cabecalho.writeUInt32LE(0x02014b50, 0);
  cabecalho.writeUInt16LE(20, 4);
  cabecalho.writeUInt16LE(20, 6);
  cabecalho.writeUInt16LE(0x0800, 8);
  cabecalho.writeUInt16LE(8, 10);
  cabecalho.writeUInt32LE(0, 12);
  cabecalho.writeUInt32LE(crc, 16);
  cabecalho.writeUInt32LE(comprimido.length, 20);
  cabecalho.writeUInt32LE(dados.length, 24);
  cabecalho.writeUInt16LE(nome.length, 28);
  cabecalho.writeUInt32LE(deslocamento, 42);
  central.push(cabecalho, nome);

  deslocamento += local.length + nome.length + comprimido.length;
}

const tamanhoCentral = central.reduce((soma, b) => soma + b.length, 0);
const fim = Buffer.alloc(22);
fim.writeUInt32LE(0x06054b50, 0);
fim.writeUInt16LE(central.length / 2, 8);
fim.writeUInt16LE(central.length / 2, 10);
fim.writeUInt32LE(tamanhoCentral, 12);
fim.writeUInt32LE(deslocamento, 16);

writeFileSync(destino, Buffer.concat([...locais, ...central, fim]));
console.log(`ZIP gerado: extension/${destino} (${central.length / 2} arquivos)`);
