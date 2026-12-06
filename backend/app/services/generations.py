"""生成のジョブ（画像生成・効果音・ボイス）の作成・取り消し・削除で共通の上限と例外
（23_api_image.md・27_api_sound.md・28_api_voice.md の「5.」）。

画像生成（app/services/image_generations.py）・効果音（app/services/sound_generations.py）・
ボイス（app/services/voice_generations.py）から使う（refactor/10 で
app/services/image_generations.py から移した）。上限は機能ごとに別に数える
（画像生成・効果音・ボイスの待ちは足さない）。
"""

# 1人の待ち・生成中の生成の上限（すべてのプロジェクトを通して数える）
ACTIVE_GENERATIONS_MAX_COUNT = 3


class ActiveGenerationsLimitError(Exception):
    """待ち・生成中の生成が上限（3 件）に達している。"""


class GenerationNotCancelableError(Exception):
    """待ち・生成中でない生成を取り消そうとした。"""


class GenerationNotDeletableError(Exception):
    """待ち・生成中の生成を削除しようとした。"""
