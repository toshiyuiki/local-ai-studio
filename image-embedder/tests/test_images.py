"""画像の読み込み・RGB・サムネイルのテスト。"""

import io

import pytest
from PIL import Image

from app.images import (
    ImageError,
    decode_base64,
    load_image,
    make_thumbnail,
    to_rgb,
)
from tests.conftest import encode_image


def test_decode_base64_rejects_non_base64() -> None:
    with pytest.raises(ImageError) as exc_info:
        decode_base64("abc$")
    assert exc_info.value.code == "invalid_image"


def test_load_image_applies_exif_orientation() -> None:
    # 横長の画像に「90 度回す」（Orientation=6）の EXIF を付ける
    image = Image.new("RGB", (40, 20))
    exif = Image.Exif()
    exif[0x0112] = 6
    raw = encode_image(image, "JPEG", exif=exif)

    loaded = load_image(raw)

    assert loaded.format == "JPEG"
    assert loaded.image.size == (20, 40)


def test_load_image_fills_transparency_with_white() -> None:
    image = Image.new("RGBA", (4, 4), (255, 0, 0, 0))
    image.putpixel((0, 0), (0, 0, 255, 255))
    raw = encode_image(image, "PNG")

    loaded = load_image(raw)

    assert loaded.image.mode == "RGB"
    assert loaded.image.getpixel((1, 1)) == (255, 255, 255)
    assert loaded.image.getpixel((0, 0)) == (0, 0, 255)


def test_to_rgb_fills_palette_transparency_with_white() -> None:
    image = Image.new("P", (2, 1))
    image.putpalette([0, 0, 0, 255, 0, 0] + [0] * 762)
    image.putpixel((0, 0), 0)
    image.putpixel((1, 0), 1)
    image.info["transparency"] = 0

    rgb = to_rgb(image)

    assert rgb.mode == "RGB"
    assert rgb.getpixel((0, 0)) == (255, 255, 255)
    assert rgb.getpixel((1, 0)) == (255, 0, 0)


def test_load_image_converts_grayscale_to_rgb() -> None:
    loaded = load_image(encode_image(Image.new("L", (3, 3), 128), "PNG"))
    assert loaded.image.mode == "RGB"
    assert loaded.image.getpixel((0, 0)) == (128, 128, 128)


def test_load_image_accepts_exactly_max_pixels() -> None:
    # 4,000 万画素ちょうどは受け付ける（超えたら too_many_pixels）
    loaded = load_image(encode_image(Image.new("1", (8000, 5000)), "PNG"))
    assert loaded.image.size == (8000, 5000)


@pytest.mark.parametrize(
    ("size", "expected"),
    [((1000, 500), (256, 128)), ((300, 900), (85, 256)), ((100, 50), (100, 50))],
)
def test_make_thumbnail_fits_long_side(size: tuple[int, int], expected: tuple[int, int]) -> None:
    thumbnail = Image.open(io.BytesIO(make_thumbnail(Image.new("RGB", size))))
    assert thumbnail.format == "WEBP"
    assert thumbnail.size == expected


def test_load_image_accepts_mpo_as_jpeg() -> None:
    # 複数の画像の情報（MPF）が付いた JPEG。Pillow は MPO と判定する
    frames = [Image.new("RGB", (32, 16), (10, 20, 30)), Image.new("RGB", (32, 16))]
    raw = encode_image(frames[0], "MPO", save_all=True, append_images=frames[1:])
    assert Image.open(io.BytesIO(raw)).format == "MPO"

    loaded = load_image(raw)

    assert loaded.format == "JPEG"
    assert loaded.image.size == (32, 16)


def test_load_image_scales_16bit_grayscale_to_8bit() -> None:
    image = Image.new("I;16", (2, 1))
    image.putpixel((0, 0), 32768)
    image.putpixel((1, 0), 65535)

    loaded = load_image(encode_image(image, "PNG"))

    assert loaded.image.mode == "RGB"
    assert loaded.image.getpixel((0, 0)) == (128, 128, 128)
    assert loaded.image.getpixel((1, 0)) == (255, 255, 255)


def test_load_image_converts_cmyk_jpeg_to_rgb() -> None:
    loaded = load_image(encode_image(Image.new("CMYK", (8, 8), (0, 0, 0, 0)), "JPEG"))

    assert loaded.format == "JPEG"
    assert loaded.image.mode == "RGB"
    assert loaded.image.getpixel((0, 0))[0] > 240
