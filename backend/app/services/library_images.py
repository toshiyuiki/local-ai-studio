"""画像ライブラリの画像の管理（管理者向け。25_api_image_search.md の「3.」）。

特徴は裏で作る（app/services/image_embedding_worker.py）。ここでは画像を pending で保存するだけ。
画像ライブラリ・プロジェクトへの割り当ては image_libraries.py
（08_backend_additions.md の「12.」の③）。
ナレッジの文書の管理（app/services/knowledge_documents.py）と同じ形にそろえる。
"""

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import delete, exists, func, select
from sqlalchemy.orm import Session

from app.db.commit import commit_or_raise, flush_or_raise
from app.models import ImageLibrary, LibraryImage, User
from app.models.image_library import (
    LIBRARY_IMAGE_STATUS_ERROR,
    LIBRARY_IMAGE_STATUS_PENDING,
    LIBRARY_IMAGE_STATUS_READY,
)
from app.services.audit import Actor, record_audit
from app.services.auth import now
from app.services.image_files import (
    UnsupportedImageTypeError,
    check_image_data,
    is_supported_image_name,
)

# 一意制約の名前（db/base.py の名前の付け方による）
LIBRARY_IMAGE_NAME_UNIQUE_CONSTRAINT = "uq_library_images_library_id"

# 1つのライブラリに登録できる画像の数
LIBRARY_IMAGES_MAX_COUNT = 1000


@dataclass(frozen=True)
class ImageContent:
    """画像のバイト列と形式（サムネイル・元の画像の API で返す）。"""

    data: bytes
    content_type: str


def list_images(db: Session, library_id: int) -> Sequence[LibraryImage]:
    """ライブラリの画像を、登録した順（ID の順）に返す。

    元の画像・サムネイル・特徴の列は読まない（モデルで deferred にしてある）。
    """
    return db.scalars(
        select(LibraryImage).where(LibraryImage.library_id == library_id).order_by(LibraryImage.id)
    ).all()


def get_image(db: Session, library_id: int, image_id: int) -> LibraryImage | None:
    """ライブラリの画像を返す。ないとき・ほかのライブラリの画像のときは None。"""
    return db.scalars(
        select(LibraryImage).where(
            LibraryImage.id == image_id, LibraryImage.library_id == library_id
        )
    ).one_or_none()


def create_image(
    db: Session, library_id: int, name: str, data: bytes, created_by: User
) -> LibraryImage:
    """画像を pending で登録する（特徴は裏の作業者が作る）。この順に確かめる。

    - 名前の拡張子が .jpg・.jpeg・.png・.webp でなければ UnsupportedImageTypeError
    - バイト数が 1〜10MB の外なら ImageTooLargeError
    - 中身が JPEG・PNG・WebP でなければ UnsupportedImageTypeError
      （拡張子と中身が違っていても、中身の形式で保存する）
    - 同じライブラリに同じ名前の画像があれば LibraryImageNameTakenError
    - ライブラリの画像が 1,000 枚に達していれば LibraryImagesLimitError

    枚数の上限を同時の登録でも超えないよう、ライブラリの行をロックしてから数える
    （FOR NO KEY UPDATE。画像の行の外部キーの確認とはぶつからない）。
    """
    if not is_supported_image_name(name):
        raise UnsupportedImageTypeError
    content_type = check_image_data(data)
    db.execute(
        select(ImageLibrary.id).where(ImageLibrary.id == library_id).with_for_update(key_share=True)
    )
    if db.scalar(
        select(exists().where(LibraryImage.library_id == library_id, LibraryImage.name == name))
    ):
        db.rollback()
        raise LibraryImageNameTakenError
    count = db.scalar(
        select(func.count()).select_from(LibraryImage).where(LibraryImage.library_id == library_id)
    )
    if count is not None and count >= LIBRARY_IMAGES_MAX_COUNT:
        db.rollback()
        raise LibraryImagesLimitError
    created_at = now()
    image = LibraryImage(
        library_id=library_id,
        name=name,
        content_type=content_type,
        data=data,
        byte_size=len(data),
        status=LIBRARY_IMAGE_STATUS_PENDING,
        error_message=None,
        created_by=created_by.id,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(image)
    # 操作ログに登録した画像の ID を入れるため、先にフラッシュする
    flush_or_raise(db, LIBRARY_IMAGE_NAME_UNIQUE_CONSTRAINT, LibraryImageNameTakenError)
    record_audit(
        db,
        created_by,
        "admin.library_image.create",
        target_type="library_image",
        target_id=image.id,
        detail={"library_id": library_id, "name": name},
    )
    commit_or_raise(db, LIBRARY_IMAGE_NAME_UNIQUE_CONSTRAINT, LibraryImageNameTakenError)
    return image


def delete_image(db: Session, actor: Actor, image: LibraryImage) -> None:
    """画像を削除する（行を削除する）。

    特徴を作っている途中でも削除できる（作業者は、保存の前に画像が残っているかを確かめる）。
    """
    # 削除の前に、操作ログに入れる値を取り出しておく
    image_id, library_id, name = image.id, image.library_id, image.name
    result = db.execute(delete(LibraryImage).where(LibraryImage.id == image_id))
    # 確かめたあとに、同時に来たリクエストが先に削除していたら（消した行がなければ）記録しない
    if result.rowcount:
        record_audit(
            db,
            actor,
            "admin.library_image.delete",
            target_type="library_image",
            target_id=image_id,
            detail={"library_id": library_id, "name": name},
        )
    db.commit()


def retry_image(db: Session, actor: Actor, image: LibraryImage) -> LibraryImage:
    """error の画像を pending に戻し、error_message を空にする。

    error 以外なら LibraryImageNotRetryableError、削除されていたら LibraryImageNotFoundError。
    同時の操作に備えて、行をロックしてから確かめる。
    """
    locked = db.scalars(
        select(LibraryImage)
        .where(LibraryImage.id == image.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one_or_none()
    if locked is None:
        # 確かめたあとに、同時に来たリクエストで削除された
        db.rollback()
        raise LibraryImageNotFoundError
    if locked.status != LIBRARY_IMAGE_STATUS_ERROR:
        db.rollback()
        raise LibraryImageNotRetryableError
    locked.status = LIBRARY_IMAGE_STATUS_PENDING
    locked.error_message = None
    locked.updated_at = now()
    record_audit(
        db,
        actor,
        "admin.library_image.retry",
        target_type="library_image",
        target_id=locked.id,
        detail={"library_id": locked.library_id},
    )
    db.commit()
    return locked


def get_thumbnail(db: Session, library_id: int, image_id: int) -> bytes | None:
    """ready の画像のサムネイル（WebP）を返す。ない・ほかのライブラリ・ready でなければ None。"""
    return db.scalar(
        select(LibraryImage.thumbnail).where(
            LibraryImage.id == image_id,
            LibraryImage.library_id == library_id,
            LibraryImage.status == LIBRARY_IMAGE_STATUS_READY,
        )
    )


def get_original(db: Session, library_id: int, image_id: int) -> ImageContent | None:
    """元の画像と形式を返す（状態を問わない）。ない・ほかのライブラリの画像なら None。"""
    row = db.execute(
        select(LibraryImage.data, LibraryImage.content_type).where(
            LibraryImage.id == image_id, LibraryImage.library_id == library_id
        )
    ).one_or_none()
    if row is None:
        return None
    return ImageContent(data=row.data, content_type=row.content_type)


# ---- 例外 ----


class LibraryImageNameTakenError(Exception):
    """同じライブラリに、同じ名前の画像がすでにある。"""


class LibraryImagesLimitError(Exception):
    """ライブラリの画像が上限（1,000 枚）に達している。"""


class LibraryImageNotRetryableError(Exception):
    """error でない画像の特徴を、やり直そうとした。"""


class LibraryImageNotFoundError(Exception):
    """画像が削除されていた。"""
