"""声の一覧のテスト。28_api_voice.md の「2.」の「声の置き方」。"""

from pathlib import Path

from app.config import Settings
from app.voices import find_voice, list_voices
from tests.conftest import STYLES, make_voice_folder


def test_lists_complete_folders_in_name_order(settings: Settings) -> None:
    make_voice_folder(settings.voices_dir, "voice-b")
    make_voice_folder(settings.voices_dir, "voice-a", styles=["Neutral", "Sad"])
    voices = list_voices(settings.voices_dir)
    assert [voice.name for voice in voices] == ["voice-a", "voice-b"]
    assert voices[0].styles == ["Neutral", "Sad"]
    assert voices[1].styles == STYLES


def test_ignores_incomplete_and_invalid_folders(settings: Settings) -> None:
    voices_dir = settings.voices_dir
    make_voice_folder(voices_dir, "ok")
    # ファイルがそろっていない
    (make_voice_folder(voices_dir, "no-config") / "config.json").unlink()
    (make_voice_folder(voices_dir, "no-style") / "style_vectors.npy").unlink()
    make_voice_folder(voices_dir, "no-model", safetensors=0)
    make_voice_folder(voices_dir, "two-models", safetensors=2)
    # 名前の決まりに合わない
    make_voice_folder(voices_dir, ".hidden")
    make_voice_folder(voices_dir, "日本語")
    make_voice_folder(voices_dir, "a" * 101)
    # 壊れた config.json・スタイルがない
    (make_voice_folder(voices_dir, "broken") / "config.json").write_text("{", encoding="utf-8")
    make_voice_folder(voices_dir, "no-styles", styles=[])
    # フォルダでないもの
    (voices_dir / "file.txt").write_text("x", encoding="utf-8")
    assert [voice.name for voice in list_voices(voices_dir)] == ["ok"]


def test_uses_first_speaker(settings: Settings) -> None:
    make_voice_folder(settings.voices_dir, "multi", spk2id={"first": 3, "second": 5})
    voice = find_voice(settings.voices_dir, "multi")
    assert voice is not None
    assert voice.speaker_id == 3


def test_missing_voices_dir_is_empty(tmp_path: Path) -> None:
    assert list_voices(tmp_path / "nothing") == []


def test_find_voice_rejects_path_like_names(settings: Settings) -> None:
    make_voice_folder(settings.voices_dir, "ok")
    assert find_voice(settings.voices_dir, "ok") is not None
    assert find_voice(settings.voices_dir, "../voices/ok") is None
    assert find_voice(settings.voices_dir, "..") is None
    assert find_voice(settings.voices_dir, "missing") is None
