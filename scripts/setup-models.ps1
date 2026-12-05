# モックで使う軽量モデルをダウンロードする
# 使い方：docker compose up -d を実行したあと、プロジェクトのルートで
#   powershell -ExecutionPolicy Bypass -File scripts\setup-models.ps1

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

# ---- Ollama のモデル（LLM 2種類 + 埋め込み）----
$ollamaModels = @(
    'qwen2.5:0.5b',          # LLM（チャット）
    'gemma3:270m',           # LLM（モデル切り替えの確認用）
    'granite-embedding:278m' # 埋め込み（多言語対応）
)

foreach ($model in $ollamaModels) {
    Write-Host "[Ollama] $model をダウンロードします"
    docker compose exec -T ollama ollama pull $model
    if ($LASTEXITCODE -ne 0) { throw "[Ollama] $model のダウンロードに失敗しました" }
}

# ---- ComfyUI のモデル ----
$comfyModels = @(
    @{
        # SD1.5（fp16 版、約2.1GB）
        Path = 'data\comfyui\models\checkpoints\v1-5-pruned-emaonly-fp16.safetensors'
        Url  = 'https://huggingface.co/Comfy-Org/stable-diffusion-v1-5-archive/resolve/main/v1-5-pruned-emaonly-fp16.safetensors'
    },
    @{
        # LCM-LoRA（少ないステップ数で生成するための LoRA、約130MB）
        Path = 'data\comfyui\models\loras\lcm-lora-sdv1-5.safetensors'
        Url  = 'https://huggingface.co/latent-consistency/lcm-lora-sdv1-5/resolve/main/pytorch_lora_weights.safetensors'
    },
    @{
        # 効果音：Stable Audio Open 1.0（約4.9GB。Stability AI Community License）
        Path = 'data\comfyui\models\checkpoints\stable-audio-open-1.0.safetensors'
        Url  = 'https://huggingface.co/Comfy-Org/stable-audio-open-1.0/resolve/main/stable-audio-open-1.0.safetensors'
    },
    @{
        # 効果音の文章の読み取り：T5-base（約0.9GB。Apache-2.0）。名前を t5-base.safetensors にして置く
        Path = 'data\comfyui\models\text_encoders\t5-base.safetensors'
        Url  = 'https://huggingface.co/google-t5/t5-base/resolve/main/model.safetensors'
    }
)

foreach ($m in $comfyModels) {
    if (Test-Path $m.Path) {
        Write-Host "[ComfyUI] $($m.Path) は取得済みのためスキップします"
        continue
    }
    New-Item -ItemType Directory -Force (Split-Path $m.Path -Parent) | Out-Null
    Write-Host "[ComfyUI] $($m.Path) をダウンロードします"
    # 途中で失敗したファイルが残らないよう、一時ファイルに保存してから名前を変える
    $tmp = "$($m.Path).part"
    curl.exe -L --fail -o $tmp $m.Url
    if ($LASTEXITCODE -ne 0) { throw "[ComfyUI] $($m.Path) のダウンロードに失敗しました" }
    Move-Item $tmp $m.Path
}

# ---- image-embedder のモデル（画像検索の CLIP・DINOv2。約 950MB）----
# image-embedder は実行中にダウンロードしないため、ここで data\image-embedder\hf に取得する。
# 版（コミットの ID）は docker-compose.yml の CHARACTER_MODEL_REVISION・SIMILAR_MODEL_REVISION。
# 取得済みのファイルはダウンロードしない
Write-Host '[image-embedder] CLIP・DINOv2 をダウンロードします（時間がかかることがあります）'
docker compose run --rm --no-deps -e HF_HUB_OFFLINE=0 image-embedder python -m app.download
if ($LASTEXITCODE -ne 0) { throw '[image-embedder] モデルのダウンロードに失敗しました' }
# モデルがない間は起動に失敗しているため、起動し直してモデルを読み込ませる
docker compose restart image-embedder
if ($LASTEXITCODE -ne 0) { throw '[image-embedder] 起動し直しに失敗しました' }

Write-Host 'モデルのダウンロードが完了しました'
