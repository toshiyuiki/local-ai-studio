"""作業者のループで共通の処理（文書の埋め込み・画像の特徴・画像生成・効果音・ボイス。
08_backend_additions.md の「13.」の③）。

どの作業者も「最初に 1 回だけ戻す処理 → 1 件ずつ処理 → 処理するものがない・エラーのときは待つ」
で同じため、ループをここに置く。戻す処理・1 件の処理・ログの文言は、各作業者が渡す。
ログは呼び出し側が渡すロガーに出す（ロガーの名前と文言を、まとめる前と同じにするため）。
文書・画像はそれぞれの作業者のモジュールのロガー、
画像生成・効果音・ボイスは generation_jobs のロガー。
"""

import logging
from collections.abc import Awaitable, Callable

import anyio
from fastapi.concurrency import run_in_threadpool


async def run_worker_loop(
    reset: Callable[[], int],
    process: Callable[[], Awaitable[bool]],
    *,
    logger: logging.Logger,
    reset_message: str,
    error_message: str,
    idle_seconds: float,
) -> None:
    """作業者のループ。止める（キャンセルする）まで続ける。

    最初に reset（途中で止まった行を戻す。戻した数を返す）をスレッドで呼んでから、
    process（1 件を処理する。処理したら True）を繰り返す。reset が失敗したら、次の回にやり直す。
    処理するものがない・エラーのときは、idle_seconds 秒待ってから確かめ直す。
    reset_message は戻した数（%s）のログ、error_message はエラーのログの文言。どちらも logging の
    書式として使うので、%s のほかに % を入れない（呼び方などを埋め込むときも同じ）。
    """
    reset_done = False
    while True:
        try:
            if not reset_done:
                count = await run_in_threadpool(reset)
                reset_done = True
                if count:
                    logger.info(reset_message, count)
            processed = await process()
        except Exception:
            # DB に接続できないときなど。作業者は止めずに、待ってから続ける
            logger.exception(error_message)
            processed = False
        if not processed:
            await anyio.sleep(idle_seconds)
