# Cria os symlinks que fazem o Claude Code enxergar a pasta .agents (skills e subagentes).
# A rubrica pede: "Se a ferramenta de vocês não lê .agents, liguem a pasta por symlink".
# Requisito no Windows: Modo de Desenvolvedor ligado
#   (Configurações > Sistema > Para desenvolvedores > Modo de Desenvolvedor) ou PowerShell como administrador.
# Rode na raiz do projeto:  powershell -ExecutionPolicy Bypass -File tools\criar-links.ps1

$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

# Faz o git guardar os links como symlinks (e não como arquivos de texto)
git config core.symlinks true

New-Item -ItemType Directory -Force ".claude" | Out-Null

foreach ($nome in "skills", "agents") {
    $link = Join-Path ".claude" $nome
    if (Test-Path $link) {
        $item = Get-Item $link -Force
        if ($item.LinkType -eq "SymbolicLink") { Write-Host "ok: $link já é symlink"; continue }
        throw "$link já existe e não é symlink. Apague e rode de novo."
    }
    New-Item -ItemType SymbolicLink -Path $link -Target (Join-Path ".." (Join-Path ".agents" $nome)) | Out-Null
    Write-Host "criado: $link -> ../.agents/$nome"
}

Write-Host ""
Write-Host "Confira: Get-ChildItem .claude -Force | Select-Object Name, LinkType, Target"
