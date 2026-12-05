"""ComfyUI で生成するジョブ（画像生成・効果音）のテーブルで共通の値
（33_data_image.md の image_generations、37_data_sound.md の sound_generations）。

画像生成と効果音のテーブルは、状態・prompt_id・失敗の文・シードの列が同じ形のため、値をここにまとめる
（refactor/10 で app/models/image.py・app/schemas・app/services/image_generations.py から移した）。
"""

# 生成の状態（status）
GENERATION_STATUS_QUEUED = "queued"
GENERATION_STATUS_RUNNING = "running"
GENERATION_STATUS_COMPLETED = "completed"
GENERATION_STATUS_ERROR = "error"
GENERATION_STATUS_CANCELED = "canceled"
# 待ち・生成中（取り消せる・削除できない・1人 3 件までと数える状態）
GENERATION_ACTIVE_STATUSES = (GENERATION_STATUS_QUEUED, GENERATION_STATUS_RUNNING)

# ComfyUI の prompt_id・error_message の最大の長さ
COMFYUI_PROMPT_ID_MAX_LENGTH = 64
GENERATION_ERROR_MESSAGE_MAX_LENGTH = 200

# シードの最大値（API で受け付ける最大値。省略したときは 0〜この値から乱数で決める）
GENERATION_SEED_MAX = 4294967295
