#!/usr/bin/env sh
# Mac/Linux: cria os symlinks que fazem o Claude Code enxergar a pasta .agents (rode na raiz do projeto).
set -e
mkdir -p .claude
for nome in skills agents; do
  [ -L ".claude/$nome" ] && { echo "ok: .claude/$nome já é symlink"; continue; }
  ln -s "../.agents/$nome" ".claude/$nome" && echo "criado: .claude/$nome -> ../.agents/$nome"
done
