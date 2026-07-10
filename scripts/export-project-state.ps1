param(
    [string]$OutputName = "desktop-buddy-state-report"
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Output = Join-Path $Root $OutputName
$ZipPath = "$Output.zip"

if (Test-Path $Output) { Remove-Item $Output -Recurse -Force }
if (Test-Path $ZipPath) { Remove-Item $ZipPath -Force }
New-Item -ItemType Directory -Path $Output | Out-Null
New-Item -ItemType Directory -Path (Join-Path $Output "configs") | Out-Null

$generatedAt = Get-Date -Format "yyyy-MM-dd HH:mm:ss K"
@"
Desktop Buddy project state report
Generated: $generatedAt
Root: $Root

This report intentionally excludes .env files, credentials, node_modules, target, build output,
large character/model assets, local voice models, and the private memory database.
"@ | Set-Content (Join-Path $Output "README.txt") -Encoding UTF8

$sourceRoots = @("src", "src-tauri/src", "scripts", "docs")
$manifest = foreach ($relativeRoot in $sourceRoots) {
    $absoluteRoot = Join-Path $Root $relativeRoot
    if (-not (Test-Path $absoluteRoot)) { continue }
    Get-ChildItem $absoluteRoot -Recurse -File | ForEach-Object {
        [PSCustomObject]@{
            Path = $_.FullName.Substring($Root.Length + 1).Replace("\", "/")
            SizeBytes = $_.Length
            LastWriteTime = $_.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss")
            SHA256 = (Get-FileHash $_.FullName -Algorithm SHA256).Hash
        }
    }
}
$manifest | Sort-Object Path | Export-Csv (Join-Path $Output "source-manifest.csv") -NoTypeInformation -Encoding UTF8
$manifest | Sort-Object Path | ForEach-Object { "{0}`t{1}`t{2}" -f $_.Path, $_.SizeBytes, $_.LastWriteTime } |
    Set-Content (Join-Path $Output "source-tree.txt") -Encoding UTF8

$configCandidates = @(
    "package.json", "package-lock.json", "vite.config.ts", "vite.config.js",
    "tsconfig.json", "tsconfig.app.json", "tsconfig.node.json",
    "src-tauri/Cargo.toml", "src-tauri/tauri.conf.json", "src-tauri/tauri.conf.json5",
    ".gitignore"
)
foreach ($relativePath in $configCandidates) {
    $source = Join-Path $Root $relativePath
    if (Test-Path $source) {
        $safeName = $relativePath.Replace("/", "__").Replace("\", "__")
        Copy-Item $source (Join-Path $Output "configs\$safeName")
    }
}

function Get-ToolVersion([string]$CommandName, [string[]]$Arguments) {
    if (-not (Get-Command $CommandName -ErrorAction SilentlyContinue)) {
        return "not found"
    }
    return (& $CommandName @Arguments 2>&1 | Out-String).Trim()
}
@(
    "Node: $(Get-ToolVersion 'node' @('--version'))",
    "npm: $(Get-ToolVersion 'npm' @('--version'))",
    "Rust: $(Get-ToolVersion 'rustc' @('--version'))",
    "Cargo: $(Get-ToolVersion 'cargo' @('--version'))"
) | Set-Content (Join-Path $Output "tool-versions.txt") -Encoding UTF8

if (Test-Path (Join-Path $Root ".git")) {
    Push-Location $Root
    try {
        git status --short | Set-Content (Join-Path $Output "git-status.txt") -Encoding UTF8
        git log -n 30 --date=iso --pretty=format:"%h`t%ad`t%an`t%s" |
            Set-Content (Join-Path $Output "git-log.txt") -Encoding UTF8
        git diff --stat | Set-Content (Join-Path $Output "git-diff-stat.txt") -Encoding UTF8
        git diff --name-status | Set-Content (Join-Path $Output "git-diff-files.txt") -Encoding UTF8
    } finally {
        Pop-Location
    }
} else {
    "No .git directory was found." | Set-Content (Join-Path $Output "git-status.txt") -Encoding UTF8
}

$envSearchRoots = @($Root) + ($sourceRoots | ForEach-Object { Join-Path $Root $_ } | Where-Object { Test-Path $_ })
$envFiles = foreach ($searchRoot in $envSearchRoots) {
    Get-ChildItem $searchRoot -File -Force -Filter ".env*" -ErrorAction SilentlyContinue |
        ForEach-Object { $_.FullName.Substring($Root.Length + 1).Replace("\", "/") }
}
@(
    "Environment files detected by name only; their contents are NOT exported:",
    ($envFiles | Sort-Object)
) | Set-Content (Join-Path $Output "environment-file-names-only.txt") -Encoding UTF8

Compress-Archive -Path "$Output\*" -DestinationPath $ZipPath -CompressionLevel Optimal
Write-Host "Created: $ZipPath"
