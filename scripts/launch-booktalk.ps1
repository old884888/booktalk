param(
  [ValidateSet('start', 'stop', 'status')]
  [string]$Action = 'start',
  [switch]$NoBrowser,
  [switch]$Rebuild
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Url = 'http://127.0.0.1:8787'
$HealthUrl = "$Url/api/health"
$PidFile = Join-Path $RepoRoot '.booktalk.pid'
$LogDir = Join-Path $RepoRoot 'data\logs'
$OutLog = Join-Path $LogDir 'server-out.log'
$ErrLog = Join-Path $LogDir 'server-err.log'
$ServerEntry = Join-Path $RepoRoot 'apps\server\dist\main.js'

function Write-Step([string]$Text) { Write-Host "· $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "[OK] $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "[!] $Text" -ForegroundColor Yellow }
function Write-Fail([string]$Text) { Write-Host "[X] $Text" -ForegroundColor Red }

function Open-Browser {
  try {
    Start-Process $Url
  } catch {
    Write-Warn "没打开浏览器，请手动访问 $Url"
  }
}

function Get-Health {
  try {
    return Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
  } catch {
    return $null
  }
}

function Resolve-Node {
  if ($env:BOOKTALK_NODE -and (Test-Path $env:BOOKTALK_NODE)) { return $env:BOOKTALK_NODE }

  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source) { return $cmd.Source }

  $candidates = @()
  if ($env:DSH_HOME) {
    $candidates += Join-Path $env:DSH_HOME 'dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
  }
  if ($env:USERPROFILE) {
    $candidates += Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
  }
  if ($env:ProgramFiles) { $candidates += Join-Path $env:ProgramFiles 'nodejs\node.exe' }
  if ($env:LOCALAPPDATA) {
    $candidates += Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'
    $candidates += Join-Path $env:LOCALAPPDATA 'fnm\aliases\default\node.exe'
  }
  foreach ($candidate in $candidates) {
    if (Test-Path $candidate) { return $candidate }
  }
  return $null
}

# pnpm 可能只存在于 DSH 运行时里（一个 .mjs 文件），所以返回“怎么跑”而不是“一个 exe”
function Resolve-Pnpm {
  $cmd = Get-Command pnpm -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source) { return @{ Kind = 'exe'; Path = $cmd.Source } }

  $candidates = @()
  if ($env:DSH_HOME) {
    $candidates += Join-Path $env:DSH_HOME 'dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs'
  }
  if ($env:USERPROFILE) {
    $candidates += Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs'
  }
  if ($env:APPDATA) { $candidates += Join-Path $env:APPDATA 'npm\pnpm.cmd' }
  if ($env:LOCALAPPDATA) { $candidates += Join-Path $env:LOCALAPPDATA 'pnpm\pnpm.exe' }
  foreach ($candidate in $candidates) {
    if (Test-Path $candidate) {
      if ($candidate -like '*.mjs') { return @{ Kind = 'mjs'; Path = $candidate } }
      return @{ Kind = 'exe'; Path = $candidate }
    }
  }
  return $null
}

function Test-BuildStale {
  $serverDist = Join-Path $RepoRoot 'apps\server\dist\main.js'
  $webIndex = Join-Path $RepoRoot 'apps\web\dist\index.html'
  if (-not (Test-Path $serverDist) -or -not (Test-Path $webIndex)) { return $true }

  $distTime = (Get-Item $serverDist).LastWriteTime
  $webTime = (Get-Item $webIndex).LastWriteTime
  $buildTime = if ($distTime -lt $webTime) { $distTime } else { $webTime }

  $sourceDirs = @(
    (Join-Path $RepoRoot 'apps\server\src'),
    (Join-Path $RepoRoot 'apps\web\src'),
    (Join-Path $RepoRoot 'packages\core\src'),
    (Join-Path $RepoRoot 'packages\adapters\src'),
    (Join-Path $RepoRoot 'packages\providers\src')
  )
  $newest = Get-ChildItem -Path $sourceDirs -Recurse -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

  # 配置文件也算源码；不要把它们塞进上面的 -Recurse（目录和文件混传会多扫出 dist）
  $extraFiles = @(
    (Join-Path $RepoRoot 'apps\web\index.html'),
    (Join-Path $RepoRoot 'apps\web\vite.config.ts'),
    (Join-Path $RepoRoot 'apps\server\tsup.config.ts'),
    (Join-Path $RepoRoot 'pnpm-workspace.yaml'),
    (Join-Path $RepoRoot 'package.json')
  )
  foreach ($file in $extraFiles) {
    if (-not (Test-Path $file)) { continue }
    $item = Get-Item $file
    if (-not $newest -or $item.LastWriteTime -gt $newest.LastWriteTime) { $newest = $item }
  }

  if (-not $newest) { return $false }
  return ($newest.LastWriteTime -gt $buildTime)
}

function Invoke-Build([string]$NodePath) {
  $pnpm = Resolve-Pnpm
  if (-not $pnpm) {
    throw '找不到 pnpm。请先在本目录执行 pnpm i，或设置 BOOKTALK_NODE。'
  }
  Write-Step '源码比产物新，正在构建（第一次会慢一点）…'
  Push-Location $RepoRoot
  $oldPath = $env:PATH
  # 构建脚本内部用 `node` 启动 tsup/vite；Node 不一定在 PATH 里（DSH 运行时就是这样）
  $env:PATH = (Split-Path -Parent $NodePath) + ';' + $oldPath
  try {
    # 不用根目录的 `pnpm build`：那个脚本内部还会再调 pnpm，PATH 里没有 pnpm 时会失败。
    foreach ($pkg in @('@booktalk/server', '@booktalk/web')) {
      if ($pnpm.Kind -eq 'mjs') {
        & $NodePath $pnpm.Path '--filter' $pkg 'build'
      } else {
        & $pnpm.Path '--filter' $pkg 'build'
      }
      if ($LASTEXITCODE -ne 0) { throw "构建失败（退出码 $LASTEXITCODE）" }
    }
  } finally {
    $env:PATH = $oldPath
    Pop-Location
  }
}

function Start-App {
  $health = Get-Health
  if ($health) {
    Write-Ok "书说已经在运行：$Url（版本 $($health.version)）"
    if (-not $NoBrowser) { Open-Browser }
    return 0
  }

  $node = Resolve-Node
  if (-not $node) {
    Write-Fail '找不到 Node.js（需要 >= 22）。装了 Node 后重试，或设置 BOOKTALK_NODE 指向 node.exe。'
    return 1
  }

  if (-not (Test-Path (Join-Path $RepoRoot 'node_modules'))) {
    Write-Fail '依赖还没装：先在本目录执行 pnpm i，再双击启动。'
    return 1
  }

  if ($Rebuild -or (Test-BuildStale)) {
    Invoke-Build $node
  }

  if (-not (Test-Path $ServerEntry)) {
    Write-Fail '缺少后端产物 apps/server/dist/main.js，构建没成功。'
    return 1
  }

  New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
  Set-Content -Path $OutLog -Value '' -Encoding UTF8
  Set-Content -Path $ErrLog -Value '' -Encoding UTF8

  Write-Step '正在启动本地服务…'
  $quotedEntry = '"' + $ServerEntry + '"'
  $proc = Start-Process -FilePath $node -ArgumentList $quotedEntry -WorkingDirectory $RepoRoot `
    -WindowStyle Hidden -RedirectStandardOutput $OutLog -RedirectStandardError $ErrLog -PassThru
  Set-Content -Path $PidFile -Value $proc.Id -Encoding ASCII

  $deadline = (Get-Date).AddSeconds(45)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    $health = Get-Health
    if ($health) {
      Write-Ok "已启动：$Url（版本 $($health.version)）"
      Write-Host '  关闭时双击「关闭书说.bat」。' -ForegroundColor DarkGray
      if (-not $NoBrowser) { Open-Browser }
      return 0
    }
    if ($proc.HasExited) { break }
  }

  Write-Fail '启动失败，下面是最近日志：'
  foreach ($log in @($ErrLog, $OutLog)) {
    if (Test-Path $log) {
      Get-Content $log -Tail 15 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "  $_" }
    }
  }
  if (-not $proc.HasExited) { taskkill /PID $proc.Id /T /F | Out-Null }
  Remove-Item $PidFile -ErrorAction SilentlyContinue
  return 1
}

function Stop-App {
  if (-not (Test-Path $PidFile)) {
    if (Get-Health) {
      Write-Warn '服务在运行，但不是这个脚本启动的（可能是 pnpm dev）。请回原来的窗口按 Ctrl+C 关闭。'
    } else {
      Write-Ok '书说没有在运行。'
    }
    return 0
  }

  $raw = (Get-Content $PidFile -Raw -ErrorAction SilentlyContinue)
  $procId = 0
  if (-not [int]::TryParse(($raw -as [string]).Trim(), [ref]$procId) -or $procId -le 0) {
    Remove-Item $PidFile -ErrorAction SilentlyContinue
    Write-Warn '启动记录损坏，已清理。'
    return 0
  }

  $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if (-not $proc) {
    Remove-Item $PidFile -ErrorAction SilentlyContinue
    Write-Ok '进程已经不在了，已清理记录。'
    return 0
  }

  # PID 会被系统复用：确认它确实是我们的 server 再杀
  $cmdline = ''
  try {
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    if ($info) { $cmdline = [string]$info.CommandLine }
  } catch { }
  if ($cmdline -ne '' -and $cmdline -notmatch 'apps[\\/]server[\\/]dist[\\/]main\.js') {
    Remove-Item $PidFile -ErrorAction SilentlyContinue
    Write-Warn "PID $procId 现在不是书说进程，已清理记录，没有杀它。"
    return 0
  }

  Write-Step '正在关闭…'
  taskkill /PID $procId /T /F | Out-Null
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 250
    if (-not (Get-Process -Id $procId -ErrorAction SilentlyContinue)) { break }
  }
  Remove-Item $PidFile -ErrorAction SilentlyContinue

  if (Get-Health) {
    Write-Warn '端口 8787 还在响应，可能有另一个实例没关。'
  } else {
    Write-Ok '已关闭。'
  }
  Write-Host '  正在跑的改写任务会被中断，下次启动会自动恢复。' -ForegroundColor DarkGray
  return 0
}

function Show-Status {
  $health = Get-Health
  if ($health) {
    Write-Ok "运行中：$Url（版本 $($health.version)）"
  } else {
    Write-Host '未运行。'
  }
  return 0
}

try {
  switch ($Action) {
    'start' { $code = Start-App }
    'stop' { $code = Stop-App }
    'status' { $code = Show-Status }
  }
  exit $code
} catch {
  Write-Fail $_.Exception.Message
  exit 1
}
