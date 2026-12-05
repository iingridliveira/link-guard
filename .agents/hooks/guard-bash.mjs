#!/usr/bin/env node
// PreToolUse hook (Claude Code) para Bash. Bloqueia comandos que pulam verificações ou que precisam de um humano.
// Exit 2 + stderr = bloqueado; o texto do stderr vira a explicação para o agente.
// Adaptado de hooks/harness-agent-ready/guard-bash.mjs (skills-pda, Iasmim Oliveira, MIT). Ver CREDITOS.md.
import { execFileSync } from 'node:child_process';

const RULES = [
  {
    test: /(^|\s)--no-verify(\s|$)/,
    why: 'Husky e verificações fazem parte do trabalho. Tire o --no-verify e corrija o que o hook apontou.',
  },
  {
    test: /\bgit\s+commit\b[^;&|]*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/,
    why: 'git commit -n pula o Husky. Faça o commit sem ele e corrija o que o hook apontou.',
  },
  {
    test: /\bgit\s+push\b[^;&|]*\s(--force(-with-lease)?|-f)(\s|=|$)/,
    why: 'Force-push reescreve o histórico (a rubrica avalia o histórico). Faça um commit novo.',
  },
  {
    test: /\bgit\s+add\b[^;&|]*\s(-p|--patch|-i|--interactive)(\s|$)/,
    why: 'Staging interativo precisa de humano. Use caminhos explícitos: git add <arquivo> <arquivo>.',
  },
  {
    test: /\bgit\s+push\b[^;&|]*\s(HEAD:)?(main|master)(\s|$)/,
    why: 'Push direto na main é proibido (main protegida). Suba a sua branch e abra um PR.',
  },
  {
    test: /\b(gh\s+pr\s+merge)\b/,
    why: 'Merge é decisão do Samuel. Abra o PR e pare.',
  },
  {
    test: /\bgit\s+(reset\s+--hard|clean\s+-[a-zA-Z]*f|checkout\s+--\s+\.)/,
    why: "Isso descarta trabalho que pode não ser seu. Pergunte ao humano ou use git stash.",
  },
];

function currentBranch(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    process.exit(0); // formato desconhecido: nunca quebrar a sessão
  }
  if (input.tool_name !== 'Bash') process.exit(0);
  const cmd = String(input.tool_input?.command ?? '');

  for (const rule of RULES) {
    if (rule.test.test(cmd)) {
      process.stderr.write(`BLOQUEADO por .agents/hooks/guard-bash.mjs: ${rule.why}\n`);
      process.exit(2);
    }
  }

  if (/\bgit\s+commit\b/.test(cmd)) {
    const branch = currentBranch(input.cwd || process.cwd());
    if (branch === 'main' || branch === 'master') {
      process.stderr.write(
        `BLOQUEADO por .agents/hooks/guard-bash.mjs: você está na ${branch}. Crie uma branch antes: git switch -c feat/<ID>-<slug>\n`,
      );
      process.exit(2);
    }
  }
  process.exit(0);
}

main();
