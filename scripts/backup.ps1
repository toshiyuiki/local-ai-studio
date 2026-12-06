# DB と .env（指定したときはモデルのファイルも）をバックアップする（docs/specs/07_backup.md）
# 使い方：docker compose up -d で起動している状態で、プロジェクトのルートで
#   powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -IncludeModels
#   powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -Destination D:\studio-backups -Keep 14

param(
    # 保存先のフォルダ（既定はプロジェクトの backups）
    [string]$Destination = 'backups',
    # 残す世代の数
    [ValidateRange(1, 1000)]
    [int]$Keep = 7,
    # Ollama・ComfyUI・image-embedder・voice のモデルのファイルも写す
    [switch]$IncludeModels
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
# 保存先の相対パスは、実行したときのフォルダから解決する（既定の backups はプロジェクトのルートから）
if (-not $PSBoundParameters.ContainsKey('Destination')) {
    $Destination = Join-Path $projectRoot 'backups'
}
elseif (-not [System.IO.Path]::IsPathRooted($Destination)) {
    $Destination = Join-Path $PWD.Path $Destination
}
Set-Location $projectRoot

# 外部コマンドを実行し、失敗したら例外にする
function Invoke-Checked {
    param([string]$Description, [scriptblock]$Command)
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "$Description に失敗しました（終了コード $LASTEXITCODE）" }
}

# サービスのコンテナが動いていることを確かめる
function Assert-ServiceRunning {
    param([string]$Service)
    $id = docker compose ps --status running -q $Service
    if ($LASTEXITCODE -ne 0 -or -not $id) {
        throw "$Service のコンテナが動いていません。docker compose up -d で起動してください"
    }
}

# フォルダの中のファイルの大きさの合計（バイト）
function Get-FolderSize {
    param([string]$Path)
    $sum = (Get-ChildItem -LiteralPath $Path -Recurse -File -Force | Measure-Object -Property Length -Sum).Sum
    if ($sum) { return [long]$sum } else { return [long]0 }
}

$workDir = $null
try {
    # ---- 1. コンテナの確認 ----
    Assert-ServiceRunning 'db'
    if ($IncludeModels) { Assert-ServiceRunning 'ollama' }

    # ユーザー名と DB 名はコンテナの環境変数を使う（.env を読み取らない）
    $dbUser = (docker compose exec -T db printenv POSTGRES_USER | Out-String).Trim()
    $dbName = (docker compose exec -T db printenv POSTGRES_DB | Out-String).Trim()
    if (-not $dbUser -or -not $dbName) { throw 'db のコンテナから POSTGRES_USER・POSTGRES_DB を読み取れませんでした' }

    # ---- 2. 作業用のフォルダ（途中で失敗したものと見分けるため .part を付ける）----
    New-Item -ItemType Directory -Force $Destination | Out-Null
    $destRoot = (Resolve-Path -LiteralPath $Destination).Path
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $finalDir = Join-Path $destRoot $stamp
    $workDir = "$finalDir.part"
    if ((Test-Path -LiteralPath $finalDir) -or (Test-Path -LiteralPath $workDir)) {
        throw "$finalDir はすでにあります。少し待ってから実行し直してください"
    }
    New-Item -ItemType Directory $workDir | Out-Null
    Write-Host "バックアップを作ります：$finalDir"

    # ---- 3. DB（pg_dump のカスタム形式）----
    # PowerShell 5.1 はパイプでバイナリを壊すため、コンテナの中でファイルに書いてから写す
    $dumpName = "$dbName.dump"
    $containerDump = "/tmp/$dumpName"
    Write-Host "[DB] $dbName を書き出します"
    Invoke-Checked 'pg_dump' { docker compose exec -T db pg_dump -U $dbUser -d $dbName -Fc -f $containerDump }
    try {
        Invoke-Checked 'ダンプのファイルの写し' { docker compose cp "db:$containerDump" (Join-Path $workDir $dumpName) }
    }
    finally {
        docker compose exec -T db rm -f $containerDump | Out-Null
    }
    $alembicVersion = (docker compose exec -T db psql -U $dbUser -d $dbName -tAc 'select version_num from alembic_version' | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $alembicVersion) { $alembicVersion = '不明' }

    # ---- 4. .env ----
    if (Test-Path -LiteralPath '.env') {
        Write-Host '[.env] 写します'
        Copy-Item -LiteralPath '.env' -Destination (Join-Path $workDir '.env')
    }
    else {
        Write-Warning '.env がないため、写しません'
    }

    # ---- 5. モデルのファイル ----
    if ($IncludeModels) {
        $comfyModels = 'data\comfyui\models'
        if (Test-Path -LiteralPath $comfyModels) {
            Write-Host "[ComfyUI] $comfyModels を写します"
            Copy-Item -LiteralPath $comfyModels -Destination (Join-Path $workDir 'comfyui-models') -Recurse
        }
        else {
            Write-Warning "$comfyModels がないため、ComfyUI のモデルは写しません"
            New-Item -ItemType Directory (Join-Path $workDir 'comfyui-models') | Out-Null
        }

        # Ollama の目録（manifests-v2）はシンボリックリンクで、Windows では権限がないと作れないため、
        # コンテナの中で tar にまとめてから写す。鍵（id_ed25519 など）は写さない。Ollama が起動時に作り直す
        Write-Host '[Ollama] /root/.ollama/models を写します'
        $containerTar = '/tmp/ollama-models.tar'
        try {
            Invoke-Checked 'Ollama のモデルのまとめ' { docker compose exec -T ollama tar -cf $containerTar -C /root/.ollama models }
            Invoke-Checked 'Ollama のモデルの写し' { docker compose cp "ollama:$containerTar" (Join-Path $workDir 'ollama-models.tar') }
        }
        finally {
            docker compose exec -T ollama rm -f $containerTar | Out-Null
        }

        # image-embedder のモデル（Hugging Face のキャッシュ）も、snapshots がシンボリックリンクのため、
        # コンテナの中で tar にまとめる。動いているコンテナは使わず、その場限りのコンテナ（docker compose run）で、
        # /models（data\image-embedder\hf）をバックアップのフォルダへ直接 tar にする（image-embedder が止まっていても取れる）
        if (Test-Path -LiteralPath 'data\image-embedder\hf\hub' -PathType Container) {
            Write-Host '[image-embedder] data\image-embedder\hf を写します'
            Invoke-Checked 'image-embedder のモデルのまとめ' {
                docker compose run --rm --no-deps -T -v "${workDir}:/backup" image-embedder tar -cf /backup/image-embedder-models.tar -C /models hub
            }
        }
        else {
            Write-Warning 'data\image-embedder\hf\hub がないため、image-embedder のモデルは写しません'
        }

        # voice のモデル（BERT と声。フェーズ11）は、ホストのフォルダをそのまま写す（シンボリックリンクはない）。
        # voice のコンテナは動いていなくてよい
        $voiceModels = 'data\voice'
        if (Test-Path -LiteralPath $voiceModels -PathType Container) {
            Write-Host "[voice] $voiceModels を写します"
            Copy-Item -LiteralPath $voiceModels -Destination (Join-Path $workDir 'voice-models') -Recurse
        }
        else {
            Write-Warning "$voiceModels がないため、voice のモデルは写しません"
            New-Item -ItemType Directory (Join-Path $workDir 'voice-models') | Out-Null
        }
    }

    # ---- 6. info.txt ----
    # git がない・リポジトリでないときも止めない（PowerShell 5.1 では stderr をリダイレクトすると例外になるため、try で受ける）
    try {
        $commit = (git rev-parse --short HEAD | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or -not $commit) { $commit = '不明' }
    }
    catch {
        $commit = '不明'
    }
    $info = @(
        "取った日時: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')"
        "Git のコミット: $commit"
        "DB: $dbName"
        "マイグレーションの版: $alembicVersion"
        "モデルを含む: $(if ($IncludeModels) { 'はい' } else { 'いいえ' })"
    )
    Set-Content -LiteralPath (Join-Path $workDir 'info.txt') -Value $info -Encoding UTF8

    # ---- 7. 完成したら .part を外す ----
    Rename-Item -LiteralPath $workDir -NewName $stamp
    $workDir = $null

    # ---- 8. 結果（古い世代を消す前に表示する）----
    $sizeMb = [math]::Round((Get-FolderSize $finalDir) / 1MB, 1)
    Write-Host "バックアップが完了しました：$finalDir（$sizeMb MB）"
}
catch {
    Write-Host "バックアップに失敗しました：$($_.Exception.Message)" -ForegroundColor Red
    if ($workDir -and (Test-Path -LiteralPath $workDir)) {
        Write-Host "途中のフォルダを残しています（調べたら消してください）：$workDir" -ForegroundColor Red
    }
    exit 1
}

# ---- 9. 古い世代を消す（日時の名前のフォルダだけを対象にする。今回作ったものは、時計がずれていても消さない）----
# バックアップは完成しているので、消せなくても警告にとどめる
try {
    $old = Get-ChildItem -LiteralPath $destRoot -Directory |
        Where-Object { $_.Name -match '^\d{8}-\d{6}$' -and $_.Name -ne $stamp } |
        Sort-Object Name -Descending |
        Select-Object -Skip ($Keep - 1)
    foreach ($dir in $old) {
        Write-Host "古いバックアップを消します：$($dir.FullName)"
        Remove-Item -LiteralPath $dir.FullName -Recurse -Force
    }
}
catch {
    Write-Warning "バックアップは完成しましたが、古いバックアップを消せませんでした：$($_.Exception.Message)"
}
exit 0
