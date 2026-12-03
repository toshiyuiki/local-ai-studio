"""Forma のコマンドを、台本 1 本ごとに別のプロセスで動かす。26_api_model3d.md の「2.」。

一時フォルダの中で動かし、時間（timeout）とメモリ（RLIMIT_AS）に上限を付ける。
時間を超えたら、subprocess.run がプロセスを止めてから例外を出す。
"""

import json
import math
import re
import resource
import signal
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app.config import Settings

# Forma のコマンドはファイルの読み込み（load・import）が既定で有効なため、台本の段階で拒否する。
# 前の文字の境目（\b）は見ない。Forma は `1load(` を数の 1 と load( に分けて読むため
# （\b では数字の後ろの load を見逃す）。名前の一部（例：reload(）も拒否するが、困らない
LOAD_PATTERN = re.compile(r"(load|import)\s*\(")
# エラーの文の長さの上限（文字）
MAX_MESSAGE_CHARS = 1000
# 返す警告の数と、1 件の長さの上限
MAX_WARNINGS = 10
MAX_WARNING_CHARS = 300
# 台本のエラー（1）と、すき間のない立体にならない（3。--strict のとき）の終了コード
SCRIPT_ERROR_EXIT_CODES = (1, 3)
# CPU 時間の上限（RLIMIT_CPU の soft）で止まったときのシグナル。
# SIGKILL は外からの停止（OOM killer など）と区別できないため、時間切れに含めない
CPU_LIMIT_SIGNALS = (signal.SIGXCPU,)

# 台本と計算の結果のファイル名（一時フォルダの中）
SCRIPT_FILE = "script.forma"
GLB_FILE = "model.glb"
PNG_FILE = "preview.png"
STL_FILE = "model.stl"
# 書き出した GLB を読み込み直す台本と、そのファイル名（数値の取得と STL への変換に使う）
LOAD_GLB_SCRIPT = f'model = load("{GLB_FILE}")\n'
LOAD_GLB_SCRIPT_FILE = "load_glb.forma"


class FormaError(Exception):
    """計算できなかった。code は API のエラーの code（load_not_allowed など）。"""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message[:MAX_MESSAGE_CHARS]


@dataclass(frozen=True)
class Stats:
    # 外形の寸法（メートル。x・y・z）
    size: list[float]
    vertex_count: int
    face_count: int
    # つながっていない部品の数
    components: int
    watertight: bool


@dataclass(frozen=True)
class EvalResult:
    glb: bytes
    preview_png: bytes
    stats: Stats
    warnings: list[str]
    elapsed_ms: int


class FormaRunner:
    """Forma のコマンドの呼び出し。計算は呼ぶ側（main.py）が 1 本ずつ順に行う。"""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    # --- 起動時に使う ---

    def version(self) -> str:
        """Forma の版（例：0.4.2）。出力は `forma 0.4.2`。"""
        proc = self._run(["--version"], cwd=None)
        text = _decode(proc.stdout).strip()
        if proc.returncode != 0 or not text.startswith("forma "):
            raise RuntimeError(f"Forma の版を読めません：{text or _decode(proc.stderr)}")
        return text.removeprefix("forma ").strip()

    def spec(self) -> str:
        """Forma の言語の説明（LLM 用）。"""
        proc = self._run(["spec"], cwd=None)
        if proc.returncode != 0:
            raise RuntimeError(f"Forma の説明を読めません：{_decode(proc.stderr)}")
        return _decode(proc.stdout).strip()

    # --- API で使う ---

    def evaluate(self, script: str) -> EvalResult:
        """台本を計算し、GLB・プレビュー・数値を返す。できなければ FormaError。"""
        if LOAD_PATTERN.search(script):
            raise FormaError("load_not_allowed", "load・import は使えません")

        with tempfile.TemporaryDirectory(prefix="forma-") as tmp:
            work = Path(tmp)
            (work / SCRIPT_FILE).write_text(script, encoding="utf-8")
            proc = self._run(
                [
                    "eval",
                    "--json",
                    "--strict",
                    "--out",
                    GLB_FILE,
                    "--render",
                    PNG_FILE,
                    "--size",
                    str(self.settings.render_size),
                    SCRIPT_FILE,
                ],
                cwd=work,
            )
            result = _parse_json(proc.stdout)
            if proc.returncode in SCRIPT_ERROR_EXIT_CODES:
                raise FormaError("script_error", _error_message(result, proc.stderr))
            if proc.returncode != 0:
                raise _crashed(proc)

            glb_path = work / GLB_FILE
            png_path = work / PNG_FILE
            if not glb_path.is_file() or not png_path.is_file():
                raise FormaError("crashed", "Forma が GLB・プレビューを書き出しませんでした")
            max_bytes = self.settings.max_output_mb * 1024 * 1024
            if glb_path.stat().st_size > max_bytes:
                raise FormaError(
                    "too_large",
                    f"できた GLB が {self.settings.max_output_mb:g}MB を超えました",
                )

            # --json の部品の一覧は名前の順で、どれが出力された部品か分からないため、
            # 書き出した GLB を読み込み直して数値を取る
            stats = self._read_stats(work)
            warnings = [str(w)[:MAX_WARNING_CHARS] for w in result.get("warnings", [])]
            return EvalResult(
                glb=glb_path.read_bytes(),
                preview_png=png_path.read_bytes(),
                stats=stats,
                warnings=warnings[:MAX_WARNINGS],
                elapsed_ms=round(float(result.get("elapsed_ms", 0))),
            )

    def convert_to_stl(self, glb: bytes) -> bytes:
        """GLB をバイナリの STL にする。GLB として読めなければ FormaError（invalid_glb）。"""
        with tempfile.TemporaryDirectory(prefix="forma-") as tmp:
            work = Path(tmp)
            (work / GLB_FILE).write_bytes(glb)
            (work / LOAD_GLB_SCRIPT_FILE).write_text(LOAD_GLB_SCRIPT, encoding="utf-8")
            proc = self._run(
                ["eval", "--json", "--no-strict", "--out", STL_FILE, LOAD_GLB_SCRIPT_FILE], cwd=work
            )
            if proc.returncode == 1:
                raise FormaError(
                    "invalid_glb", _error_message(_parse_json(proc.stdout), proc.stderr)
                )
            if proc.returncode != 0:
                raise _crashed(proc)
            stl_path = work / STL_FILE
            if not stl_path.is_file():
                raise FormaError("crashed", "Forma が STL を書き出しませんでした")
            return stl_path.read_bytes()

    # --- 内部 ---

    def _read_stats(self, work: Path) -> Stats:
        """一時フォルダの GLB を読み込み、外形の寸法・頂点数などを取る。"""
        (work / LOAD_GLB_SCRIPT_FILE).write_text(LOAD_GLB_SCRIPT, encoding="utf-8")
        try:
            proc = self._run(["eval", "--json", "--no-strict", LOAD_GLB_SCRIPT_FILE], cwd=work)
        except FormaError as exc:
            # 台本の計算は終わっているので、読み込み直しの時間切れは台本のせいではない
            raise FormaError("crashed", f"できた GLB を読み込めません：{exc.message}") from exc
        result = _parse_json(proc.stdout)
        part = result.get("parts", {}).get("model")
        if proc.returncode != 0 or not isinstance(part, dict):
            raise FormaError(
                "crashed", f"できた GLB を読み込めません：{_error_message(result, proc.stderr)}"
            )
        return Stats(
            # float32 で保存された値の端数（0.8050000071525574 など）を丸める
            size=[round(float(v), 6) for v in part["size"]],
            vertex_count=int(part["verts"]),
            face_count=int(part["faces"]),
            components=int(part["components"]),
            watertight=bool(part["watertight"]),
        )

    def _limit_resources(self) -> None:
        """子プロセスのメモリ（仮想）と CPU 時間に上限を付ける（preexec_fn。子プロセスで動く）。"""
        memory = self.settings.memory_limit_mb * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
        # 時間の上限（timeout）で止まらなかったときの備え
        cpu = math.ceil(self.settings.time_limit_sec) + 1
        # soft で SIGXCPU（既定で終了）。hard は SIGKILL になるため、soft より 1 秒あとにする
        resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu + 1))

    def _run(self, args: list[str], cwd: Path | None) -> subprocess.CompletedProcess[bytes]:
        """Forma のコマンドを動かす。時間を超えたら FormaError（timeout）。"""
        limit = self.settings.time_limit_sec
        try:
            proc = subprocess.run(
                [self.settings.forma_bin, *args],
                cwd=cwd,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=limit,
                preexec_fn=self._limit_resources,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise _timeout(limit) from exc
        if proc.returncode < 0 and -proc.returncode in CPU_LIMIT_SIGNALS:
            raise _timeout(limit)
        return proc


def _decode(data: bytes) -> str:
    return data.decode("utf-8", "replace")


def _parse_json(stdout: bytes) -> dict:
    """--json の出力（最後の行）を読む。読めなければ空の dict。"""
    lines = _decode(stdout).strip().splitlines()
    if not lines:
        return {}
    try:
        value = json.loads(lines[-1])
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def _error_message(result: dict, stderr: bytes) -> str:
    """Forma のエラーの文。--json の error、なければ warnings（終了コード 3 のとき）、
    なければ標準エラー出力の先頭。"""
    error = result.get("error")
    if error:
        return str(error)
    warnings = result.get("warnings")
    if warnings:
        return "; ".join(str(w) for w in warnings)
    text = _decode(stderr).strip()
    return text or "台本を計算できませんでした"


def _timeout(limit: float) -> FormaError:
    return FormaError("timeout", f"計算が {limit:g} 秒を超えたため止めました")


def _crashed(proc: subprocess.CompletedProcess[bytes]) -> FormaError:
    """メモリの上限を含む、異常な終わり方。"""
    detail = _decode(proc.stderr).strip()
    message = f"Forma が異常終了しました（終了コード {proc.returncode}）"
    return FormaError("crashed", f"{message}：{detail}" if detail else message)
