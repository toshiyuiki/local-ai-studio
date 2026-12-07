"""LLM のファイル（GGUF）からの取り込み（21_api_llm_chat.md の「9.」、08 の「15.」）。

管理者が取り込みのフォルダ（LLM_IMPORT_DIR）に置いた GGUF を、Ollama に送ってモデルを作る。
フォルダは読むだけで、置いた元のファイルは消さない。
"""

import asyncio
import hashlib
import logging
import os
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from app.services.ollama import OllamaClient, OllamaModel, open_without_symlink

_logger = logging.getLogger(__name__)

# 取り込めるファイルの拡張子（大文字・小文字を問わない）
IMPORT_FILE_SUFFIX = ".gguf"

# ハッシュを計算するときに、一度に読むファイルの大きさ（バイト）
HASH_CHUNK_SIZE = 1024 * 1024

# 取り込みは 1 件ずつにする
# （backend は 1 つのプロセスで動かしているため、プロセスの中のロックで足りる）
_import_lock = asyncio.Lock()


@dataclass(frozen=True)
class ImportFile:
    """取り込めるファイル。"""

    file_name: str
    # 大きさ（バイト）
    size: int
    # 更新日時（UTC）
    modified_at: datetime


class ImportBusyError(Exception):
    """ほかの取り込みの途中。"""


class ImportFileNotFoundError(Exception):
    """取り込めるファイルの一覧に、そのファイルがない。"""


class ImportFileReadError(Exception):
    """ファイルを読めなかった（途中で消された・権限がないなど）。"""


class ModelNameTakenError(Exception):
    """同じ名前のモデルが、すでに Ollama にある。"""


class NotLlmModelError(Exception):
    """取り込んだモデルが LLM として使えない（埋め込み専用など）。Ollama からは消した。"""


def list_import_files(directory: Path) -> list[ImportFile]:
    """フォルダの直下の、取り込める GGUF を、ファイル名の順（コードポイントの順）に返す。

    フォルダの中のフォルダ・シンボリックリンク・名前が「.」で始まるものは除く。
    フォルダがないときは空の一覧。
    """
    try:
        entries = list(os.scandir(directory))
    except (FileNotFoundError, NotADirectoryError):
        return []
    files: list[ImportFile] = []
    for entry in entries:
        if not _is_import_file(entry):
            continue
        try:
            stat = entry.stat(follow_symlinks=False)
        except OSError:
            # 一覧を作っている間に消されたファイルは出さない
            continue
        files.append(
            ImportFile(
                file_name=entry.name,
                size=stat.st_size,
                modified_at=datetime.fromtimestamp(stat.st_mtime, UTC),
            )
        )
    return sorted(files, key=lambda file: file.file_name)


def _is_import_file(entry: os.DirEntry[str]) -> bool:
    """取り込めるファイルか（ふつうのファイルで、拡張子が .gguf で、名前が「.」で始まらない）。"""
    if entry.name.startswith(".") or not entry.name.lower().endswith(IMPORT_FILE_SUFFIX):
        return False
    try:
        return not entry.is_symlink() and entry.is_file(follow_symlinks=False)
    except OSError:
        return False


def find_import_file(directory: Path, file_name: str) -> ImportFile | None:
    """取り込めるファイルの一覧から、名前の合うファイルを返す（なければ None）。

    一覧に出るものだけを使うので、/ や .. を含む名前・フォルダの外のファイルは見つからない。
    """
    for file in list_import_files(directory):
        if file.file_name == file_name:
            return file
    return None


def sha256_of_file(path: Path) -> str:
    """ファイルの SHA-256 を、16 進数の文字列で返す（少しずつ読む）。読めなければ OSError。"""
    digest = hashlib.sha256()
    # 一覧を作ったあとにリンクへ差し替えられても、フォルダの外を読まない
    with open_without_symlink(path) as file:
        while chunk := file.read(HASH_CHUNK_SIZE):
            digest.update(chunk)
    return digest.hexdigest()


async def import_llm_file(
    ollama: OllamaClient, directory: Path, file_name: str, model_name: str
) -> tuple[OllamaModel, ImportFile]:
    """ファイルを Ollama に取り込み、できた LLM と、取り込んだファイルを返す。

    model_name は、タグを付けた名前（「:latest」を補ったもの）を渡す。
    - ほかの取り込みの途中：ImportBusyError（待たない）
    - ファイルがない：ImportFileNotFoundError。読めない：ImportFileReadError
    - 同じ名前のモデルがある：ModelNameTakenError
    - LLM として使えない（completion がない）：NotLlmModelError（Ollama から消してから投げる）
    - Ollama に接続できない・想定しない応答：OllamaUnavailableError
    - Ollama がモデルを作れなかった：OllamaCreateError
    """
    if _import_lock.locked():
        raise ImportBusyError
    async with _import_lock:
        # Windows のフォルダのマウントでは一覧が遅いことがあるため、スレッドで作る
        file = await asyncio.to_thread(find_import_file, directory, file_name)
        if file is None:
            raise ImportFileNotFoundError
        if model_name in await ollama.list_model_names():
            raise ModelNameTakenError
        path = directory / file.file_name
        try:
            digest = await asyncio.to_thread(sha256_of_file, path)
            if not await ollama.has_blob(digest):
                await ollama.push_blob(digest, path)
        except OSError as error:
            raise ImportFileReadError from error
        await ollama.create_model(model_name, file.file_name, digest)
        model = next((m for m in await ollama.list_models() if m.name == model_name), None)
        if model is None:
            await _delete_quietly(ollama, model_name)
            raise NotLlmModelError
        return model, file


async def _delete_quietly(ollama: OllamaClient, name: str) -> None:
    """LLM として使えないモデルを消す。

    消せなくても、利用者には「LLM として使えない」を返す
    （消せなかったモデルは LLM の一覧に出ない）。
    消せなかったことはログに出す。
    """
    try:
        await ollama.delete_model(name)
    except Exception:
        _logger.exception("LLM として使えないモデル「%s」を Ollama から消せませんでした", name)
