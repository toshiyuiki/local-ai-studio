"""ComfyUI で生成するジョブ（画像生成・効果音）の作成・取り消し・削除で共通の上限と例外
（23_api_image.md・27_api_sound.md の「5.」）。

画像生成（app/services/image_generations.py）と効果音（app/services/sound_generations.py）の
両方から使う（refactor/10 で app/services/image_generations.py から移した）。
上限は機能ごとに別に数える（画像生成の待ちと効果音の待ちは足さない）。
"""

# 1人の待ち・生成中の生成の上限（すべてのプロジェクトを通して数える）
ACTIVE_GENERATIONS_MAX_COUNT = 3


class ActiveGenerationsLimitError(Exception):
    """待ち・生成中の生成が上限（3 件）に達している。"""


class GenerationNotCancelableError(Exception):
    """待ち・生成中でない生成を取り消そうとした。"""


class GenerationNotDeletableError(Exception):
    """待ち・生成中の生成を削除しようとした。"""
