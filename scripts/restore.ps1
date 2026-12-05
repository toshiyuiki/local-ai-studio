# バックアップ（scripts\backup.ps1 で作ったもの）から DB（指定したときはモデルのファイルも）を戻す（docs/specs/07_backup.md）
# .env は戻さない。必要なときは、バックアップのフォルダの .env を手で写す
# 使い方：docker compose up -d で起動している状態で、プロジェクトのルートで
#   powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\20261121-153000
#   powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\20261121-153000 -Database studio_restore_check
#   powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -BackupPath backups\20261121-153000 -IncludeModels

param(
    # 戻すバックアップのフォルダ
    [Parameter(Mandatory = $true)]
    [string]$BackupPath,
    # 復元先の DB の名前（既定は db のコンテナの POSTGRES_DB）
    [string]$Database = '',
    # モデルのファイルも戻す
    [switch]$IncludeModels,
    # 確認を求めない
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
# バックアップのフォルダの相対パスは、実行したときのフォルダから解決する
if (-not [System.IO.Path]::IsPathRooted($BackupPath)) {
    $BackupPath = Join-Path $PWD.Path $BackupPath
}
Set-Location (Split-Path $PSScriptRoot -Parent)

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

# フォルダの中のファイルを、同じ相対パスで写す（同じ名前のファイルは上書き）
function Copy-FolderContents {
    param([string]$Source, [string]$Target)
    $sourceRoot = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
    foreach ($file in Get-ChildItem -LiteralPath $sourceRoot -Recurse -File -Force) {
        $relative = $file.FullName.Substring($sourceRoot.Length + 1)
        $dest = Join-Path $Target $relative
        New-Item -ItemType Directory -Force (Split-Path $dest -Parent) | Out-Null
        Copy-Item -LiteralPath $file.FullName -Destination $dest -Force
    }
}

$backendStopped = $false
$exitCode = 0
try {
    # ---- 1. バックアップのフォルダとコンテナの確認 ----
    if (-not (Test-Path -LiteralPath $BackupPath -PathType Container)) {
        throw "$BackupPath がありません"
    }
    $backupDir = (Resolve-Path -LiteralPath $BackupPath).Path
    $dumps = @(Get-ChildItem -LiteralPath $backupDir -File -Filter '*.dump')
    if ($dumps.Count -ne 1) {
        throw "$backupDir に .dump のファイルが1つだけあることを確かめられません（$($dumps.Count) 個）"
    }
    $dumpFile = $dumps[0].FullName
    if ($IncludeModels) {
        if (-not (Test-Path -LiteralPath (Join-Path $backupDir 'comfyui-models') -PathType Container) -or
            -not (Test-Path -LiteralPath (Join-Path $backupDir 'ollama-models.tar') -PathType Leaf)) {
            throw "$backupDir に comfyui-models・ollama-models.tar がありません（-IncludeModels を付けて取ったバックアップではありません）"
        }
    }
    # image-embedder のモデルは、フェーズ7より前に取ったバックアップにはない。そのときは戻さない
    $embedderTarFile = Join-Path $backupDir 'image-embedder-models.tar'
    $restoreEmbedder = $IncludeModels -and (Test-Path -LiteralPath $embedderTarFile -PathType Leaf)
    if ($IncludeModels -and -not $restoreEmbedder) {
        Write-Warning "$backupDir に image-embedder-models.tar がないため、image-embedder のモデルは戻しません"
    }
    # voice のモデルは、フェーズ11より前に取ったバックアップにはない。そのときは戻さない
    $voiceModelsDir = Join-Path $backupDir 'voice-models'
    $restoreVoice = $IncludeModels -and (Test-Path -LiteralPath $voiceModelsDir -PathType Container)
    if ($IncludeModels -and -not $restoreVoice) {
        Write-Warning "$backupDir に voice-models がないため、voice のモデルは戻しません"
    }
    Assert-ServiceRunning 'db'
    if ($IncludeModels) { Assert-ServiceRunning 'ollama' }
    # image-embedder は動いていなくてよい（モデルがないと起動に失敗するため。8. でその場限りのコンテナを使う）
    # voice も動いていなくてよい（ホストのフォルダへ写すだけのため）

    $dbUser = (docker compose exec -T db printenv POSTGRES_USER | Out-String).Trim()
    $mainDb = (docker compose exec -T db printenv POSTGRES_DB | Out-String).Trim()
    if (-not $dbUser -or -not $mainDb) { throw 'db のコンテナから POSTGRES_USER・POSTGRES_DB を読み取れませんでした' }

    # ---- 2. 復元先の DB の名前の確認 ----
    if (-not $Database) { $Database = $mainDb }
    if ($Database -cnotmatch '^[a-z0-9_]+$') {
        throw "復元先の DB の名前は、英小文字・数字・_ だけにしてください：$Database"
    }
    $forbidden = @("${mainDb}_test", 'postgres', 'template0', 'template1')
    if ($forbidden -contains $Database) {
        throw "$Database には戻せません（テスト用・PostgreSQL の管理用の DB のため）"
    }
    $isMainDb = ($Database -eq $mainDb)

    # ---- 3. 確認 ----
    if (-not $Force) {
        $message = "DB「$Database」の中身を消して、$backupDir の内容に戻します。"
        if ($IncludeModels) { $message += 'モデルのファイルも戻します。' }
        $answer = Read-Host "$message よろしければ yes と入力してください"
        if ($answer -ne 'yes') {
            Write-Host '取りやめました'
            exit 0
        }
    }

    # ---- 4. 開発用の DB に戻すときは backend を止める（DB の接続と裏の作業者を止めるため）----
    # 最初から止まっていたときは、止めることも、あとで起動することもしない
    $backendRunning = docker compose ps --status running -q backend
    if ($isMainDb -and $backendRunning) {
        Write-Host '[backend] 止めます'
        Invoke-Checked 'backend の停止' { docker compose stop backend }
        $backendStopped = $true
    }

    # ---- 5・6. DB を作り直して戻す ----
    $containerDump = '/tmp/restore.dump'
    Invoke-Checked 'ダンプのファイルの写し' { docker compose cp $dumpFile "db:$containerDump" }
    try {
        Write-Host "[DB] $Database を作り直します"
        Invoke-Checked 'dropdb' { docker compose exec -T db dropdb -U $dbUser --if-exists --force $Database }
        Invoke-Checked 'createdb' { docker compose exec -T db createdb -U $dbUser $Database }
        Write-Host "[DB] $Database に戻します"
        Invoke-Checked 'pg_restore' { docker compose exec -T db pg_restore -U $dbUser --exit-on-error --no-owner -d $Database $containerDump }
    }
    finally {
        docker compose exec -T db rm -f $containerDump | Out-Null
    }

    # ---- 7. 主なテーブルの行数を表示する（確かめるため）----
    $tables = @('users', 'projects', 'conversations', 'messages', 'knowledge_bases', 'documents',
        'document_chunks', 'image_generations', 'generated_images', 'audit_logs')
    $sql = ($tables | ForEach-Object { "select '$_' as table_name, count(*) as row_count from $_" }) -join ' union all '
    Write-Host "[DB] $Database の行数"
    Invoke-Checked '行数の確認' { docker compose exec -T db psql -U $dbUser -d $Database -c $sql }

    # ---- 8. モデルのファイル ----
    if ($IncludeModels) {
        Write-Host '[ComfyUI] data\comfyui\models へ戻します'
        Copy-FolderContents (Join-Path $backupDir 'comfyui-models') 'data\comfyui\models'

        # tar をコンテナへ写し、/root/.ollama に展開する（同じ名前のファイルは上書き）
        Write-Host '[Ollama] /root/.ollama/models へ戻します'
        $containerTar = '/tmp/ollama-models.tar'
        try {
            Invoke-Checked 'Ollama のモデルの写し' { docker compose cp (Join-Path $backupDir 'ollama-models.tar') "ollama:$containerTar" }
            Invoke-Checked 'Ollama のモデルの展開' { docker compose exec -T ollama tar -xf $containerTar -C /root/.ollama }
        }
        finally {
            docker compose exec -T ollama rm -f $containerTar | Out-Null
        }
        Invoke-Checked 'ollama の起動し直し' { docker compose restart ollama }

        if ($restoreEmbedder) {
            # その場限りのコンテナ（docker compose run）で、バックアップのフォルダの tar を
            # /models（data\image-embedder\hf）に展開する（同じ名前のファイルは上書き）。
            # モデルがなく image-embedder が起動に失敗しているとき（PC を作り直したときなど）も戻せる
            Write-Host '[image-embedder] data\image-embedder\hf へ戻します'
            Invoke-Checked 'image-embedder のモデルの展開' {
                docker compose run --rm --no-deps -T -v "${backupDir}:/backup:ro" image-embedder tar -xf /backup/image-embedder-models.tar -C /models
            }
            # コンテナを作り直して起動し、モデルを読み込み直す（動いていても止まっていても、
            # 起動に失敗し続けていても、読み込みは 1 回）
            Invoke-Checked 'image-embedder の起動し直し' { docker compose up -d --no-deps --force-recreate image-embedder }
        }

        if ($restoreVoice) {
            # 同じ名前のファイルは上書きし、バックアップにないファイル（あとから置いた声など）は消さない
            Write-Host '[voice] data\voice へ戻します'
            Copy-FolderContents $voiceModelsDir 'data\voice'
            # 読み込んだ声はメモリに残るため、起動し直す（次の生成のときに読み込み直す）
            Invoke-Checked 'voice の起動し直し' { docker compose restart voice }
        }
    }

    Write-Host "復元が完了しました：$Database"
}
catch {
    Write-Host "復元に失敗しました：$($_.Exception.Message)" -ForegroundColor Red
    $exitCode = 1
}
finally {
    # ---- 9. 止めた backend を起動する（失敗したときも起動し直す）----
    # 起動時にマイグレーションが適用されるので、古い版のバックアップでも今のコードに合う
    if ($backendStopped) {
        Write-Host '[backend] 起動します'
        docker compose start backend
        if ($LASTEXITCODE -ne 0) {
            Write-Host 'backend を起動できませんでした。docker compose start backend を実行してください' -ForegroundColor Red
            $exitCode = 1
        }
    }
}
exit $exitCode
