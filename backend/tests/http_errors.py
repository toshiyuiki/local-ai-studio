"""接続の失敗でない httpx2 の例外を起こす、MockTransport の応答。

08_backend_additions.md の「9.」。

外部サービスのクライアントのテストで使う。
"""

import httpx2


def broken_gzip_response(request: httpx2.Request) -> httpx2.Response:
    """gzip と名乗るのに中身が gzip でない応答。

    応答を作るときに中身を読むため、ここで httpx2.DecodingError になる
    （送信の中で起きるので、壊れた応答を受け取ったときと同じになる）。
    """
    return httpx2.Response(200, headers={"Content-Encoding": "gzip"}, content=b"not gzip")


def raise_too_many_redirects(request: httpx2.Request) -> httpx2.Response:
    """リダイレクトが多すぎるとき（httpx2.TooManyRedirects）。"""
    raise httpx2.TooManyRedirects("リダイレクトが多すぎます", request=request)
