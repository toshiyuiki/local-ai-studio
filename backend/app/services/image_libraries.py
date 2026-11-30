"""画像ライブラリ・画像・プロジェクトへの割り当ての管理（管理者向け）と、利用者のプロジェクトで使えるライブラリの確認・画像の一覧。

25_api_image_search.md の「3.」。

特徴は裏で作る（app/services/image_embedding_worker.py）。ここでは画像を pending で保存するだけ。
ナレッジの管理（app/services/knowledge_bases.py）と同じ形にそろえる。
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Select, delete, exists, func, select
from sqlalchemy.orm import Session

from app.db.commit import commit_or_raise, flush_or_raise
from app.models import ImageLibrary, LibraryImage, Project, ProjectImageLibrary, User
from app.models.image_library import (
    LIBRARY_IMAGE_STATUS_ERROR,
    LIBRARY_IMAGE_STATUS_PENDING,
    LIBRARY_IMAGE_STATUS_READY,
)
from app.services.audit import Actor, allowance_detail, changed_values, record_audit
from app.services.auth import now
from app.services.image_files import (
    UnsupportedImageTypeError,
    check_image_data,
    is_supported_image_name,
)

# 一意制約・主キーの名前（db/base.py の名前の付け方による）
IMAGE_LIBRARY_NAME_UNIQUE_CONSTRAINT = "uq_image_libraries_name"
LIBRARY_IMAGE_NAME_UNIQUE_CONSTRAINT = "uq_library_images_library_id"
PROJECT_IMAGE_LIBRARY_PRIMARY_KEY = "pk_project_image_libraries"

# 1つのライブラリに登録できる画像の数
LIBRARY_IMAGES_MAX_COUNT = 1000


@dataclass(frozen=True)
class ImageLibraryWithCounts:
    """画像ライブラリと、画像の数・割り当てているプロジェクトの数。"""

    library: ImageLibrary
    image_count: int
    project_count: int


@dataclass(frozen=True)
class AssignedImageLibrary:
    """プロジェクトに割り当てた画像ライブラリと、割り当てた日時。"""

    library: ImageLibrary
    assigned_at: datetime


@dataclass(frozen=True)
class ImageContent:
    """画像のバイト列と形式（サムネイル・元の画像の API で返す）。"""

    data: bytes
    content_type: str


# ---- 画像ライブラリ ----


def _select_with_counts() -> Select[tuple[ImageLibrary, int, int]]:
    """ライブラリと、画像の数（状態を問わない）・プロジェクトの数（アーカイブも含む）を取る問い合わせ。"""
    image_count = (
        select(func.count())
        .select_from(LibraryImage)
        .where(LibraryImage.library_id == ImageLibrary.id)
        .correlate(ImageLibrary)
        .scalar_subquery()
    )
    project_count = (
        select(func.count())
        .select_from(ProjectImageLibrary)
        .where(ProjectImageLibrary.library_id == ImageLibrary.id)
        .correlate(ImageLibrary)
        .scalar_subquery()
    )
    return select(ImageLibrary, image_count, project_count)


def list_image_libraries(db: Session) -> list[ImageLibraryWithCounts]:
    """ライブラリの一覧（アーカイブしたものも含む）を、ID の順に返す。"""
    rows = db.execute(_select_with_counts().order_by(ImageLibrary.id)).all()
    return [ImageLibraryWithCounts(lib, images, projects) for lib, images, projects in rows]


def get_image_library(db: Session, library_id: int) -> ImageLibraryWithCounts | None:
    """ライブラリと件数を返す（なければ None）。"""
    row = db.execute(_select_with_counts().where(ImageLibrary.id == library_id)).one_or_none()
    if row is None:
        return None
    lib, images, projects = row
    return ImageLibraryWithCounts(lib, images, projects)


def _name_taken(db: Session, name: str, exclude_id: int | None = None) -> bool:
    """名称が、ほかのライブラリ（アーカイブしたものも含む）で使われているか。"""
    query = exists().where(ImageLibrary.name == name)
    if exclude_id is not None:
        query = query.where(ImageLibrary.id != exclude_id)
    return bool(db.scalar(select(query)))


def _commit_image_library(db: Session) -> None:
    """コミットする。名称の一意制約に反したら ImageLibraryNameTakenError。"""
    commit_or_raise(db, IMAGE_LIBRARY_NAME_UNIQUE_CONSTRAINT, ImageLibraryNameTakenError)


def create_image_library(
    db: Session, actor: Actor, name: str, description: str
) -> ImageLibraryWithCounts:
    """ライブラリを作る。名称が使われていれば ImageLibraryNameTakenError。"""
    if _name_taken(db, name):
        raise ImageLibraryNameTakenError
    created_at = now()
    library = ImageLibrary(
        name=name,
        description=description,
        is_archived=False,
        created_at=created_at,
        updated_at=created_at,
    )
    db.add(library)
    # 操作ログに作ったライブラリの ID を入れるため、先にフラッシュする
    flush_or_raise(db, IMAGE_LIBRARY_NAME_UNIQUE_CONSTRAINT, ImageLibraryNameTakenError)
    record_audit(
        db,
        actor,
        "admin.image_library.create",
        target_type="image_library",
        target_id=library.id,
        detail={"name": name, "description": description},
    )
    _commit_image_library(db)
    return ImageLibraryWithCounts(library, image_count=0, project_count=0)


def update_image_library(
    db: Session,
    actor: Actor,
    library: ImageLibrary,
    *,
    name: str | None = None,
    description: str | None = None,
    is_archived: bool | None = None,
) -> ImageLibrary:
    """ライブラリを変更する。None の項目は変えない。

    項目を1つ以上送ったときだけ updated_at を変える。

    名称が使われていれば ImageLibraryNameTakenError。
    """
    if name is not None and _name_taken(db, name, exclude_id=library.id):
        raise ImageLibraryNameTakenError
    changes = {"name": name, "description": description, "is_archived": is_archived}
    # 操作ログの detail（値を変える前に、今の値と比べる）
    detail = changed_values(library, changes)
    changed = False
    for attribute, value in changes.items():
        if value is not None:
            setattr(library, attribute, value)
            changed = True
    if changed:
        library.updated_at = now()
    if detail:
        # 何も変わらなかったら記録しない
        record_audit(
            db,
            actor,
            "admin.image_library.update",
            target_type="image_library",
            target_id=library.id,
            detail=detail,
        )
    _commit_image_library(db)
    return library


# ---- 画像 ----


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


# ---- プロジェクトへの割り当て ----


def list_project_image_libraries(db: Session, project_id: int) -> list[AssignedImageLibrary]:
    """プロジェクトに割り当てたライブラリ（アーカイブしたものも含む）を、名前の順に返す。"""
    rows = db.execute(
        select(ImageLibrary, ProjectImageLibrary.created_at)
        .join(ProjectImageLibrary, ProjectImageLibrary.library_id == ImageLibrary.id)
        .where(ProjectImageLibrary.project_id == project_id)
        .order_by(ImageLibrary.name, ImageLibrary.id)
    ).all()
    return [AssignedImageLibrary(lib, assigned_at) for lib, assigned_at in rows]


def select_available_image_libraries(project_id: int) -> Select[tuple[ImageLibrary]]:
    """プロジェクトに割り当てた、アーカイブしていないライブラリ（使えるライブラリ）を選ぶ問い合わせ。

    プロジェクトの情報の image_libraries と、画像検索のライブラリの確認で、同じ条件を使う。
    """
    return (
        select(ImageLibrary)
        .join(ProjectImageLibrary, ProjectImageLibrary.library_id == ImageLibrary.id)
        .where(
            ProjectImageLibrary.project_id == project_id,
            ImageLibrary.is_archived.is_(False),
        )
    )


def list_available_image_libraries(db: Session, project_id: int) -> Sequence[ImageLibrary]:
    """プロジェクトに割り当てた、アーカイブしていないライブラリを、名前の順に返す。"""
    return db.scalars(
        select_available_image_libraries(project_id).order_by(ImageLibrary.name, ImageLibrary.id)
    ).all()


def select_available_image_library_ids(project_id: int) -> Select[tuple[int]]:
    """プロジェクトで使えるライブラリ（割り当てた、アーカイブしていないもの）の ID の問い合わせ。"""
    return select_available_image_libraries(project_id).with_only_columns(ImageLibrary.id)


def is_available_image_library(db: Session, project_id: int, library_id: int) -> bool:
    """ライブラリが、プロジェクトに割り当てた、アーカイブしていないものか。

    画像検索と、ライブラリの画像の一覧（利用者向け）で使う。
    """
    return (
        db.scalar(
            select_available_image_library_ids(project_id).where(ImageLibrary.id == library_id)
        )
        is not None
    )


def list_available_library_ready_images(
    db: Session, project_id: int, library_id: int
) -> Sequence[LibraryImage] | None:
    """プロジェクトで使えるライブラリの ready の画像を、登録した順（ID の順）に返す（利用者向け）。

    ライブラリがプロジェクトに割り当てられていない・アーカイブしている・ないときは None。
    25_api_image_search.md の「11.」。元の画像・サムネイル・特徴の列は読まない（deferred）。
    """
    if not is_available_image_library(db, project_id, library_id):
        return None
    return db.scalars(
        select(LibraryImage)
        .where(
            LibraryImage.library_id == library_id,
            LibraryImage.status == LIBRARY_IMAGE_STATUS_READY,
        )
        .order_by(LibraryImage.id)
    ).all()


def replace_project_image_libraries(
    db: Session, actor: Actor, project_id: int, library_ids: Sequence[int]
) -> list[AssignedImageLibrary]:
    """プロジェクトに割り当てるライブラリを、library_ids でまとめて置き換える。

    決まりはナレッジと同じ（knowledge_bases.replace_project_knowledge_bases）。
    - 存在しない ID があれば ImageLibrariesNotFoundError
    - 新しく割り当てるライブラリがアーカイブ済みなら ArchivedImageLibrariesError
      （今の割り当てを残すだけなら、アーカイブ済みでもよい）
    プロジェクトの行をロックしてから今の割り当てを読み、新しく割り当てるライブラリの行は
    FOR SHARE でロックする。それでも主キーの違反になったときは ConcurrentChangeError（409）。
    追加・削除があれば、操作ログ（admin.project_image_libraries.update）を記録する。
    """
    # 外部キーの確認（メンバーの追加など）とはぶつからないよう、FOR NO KEY UPDATE にする
    db.execute(select(Project.id).where(Project.id == project_id).with_for_update(key_share=True))
    wanted = list(dict.fromkeys(library_ids))  # 重なった ID を1つにまとめる
    current = set(
        db.scalars(
            select(ProjectImageLibrary.library_id).where(
                ProjectImageLibrary.project_id == project_id
            )
        ).all()
    )
    added = [lib_id for lib_id in wanted if lib_id not in current]
    if added:
        found = {
            lib.id: lib
            for lib in db.scalars(
                select(ImageLibrary)
                .where(ImageLibrary.id.in_(added))
                .order_by(ImageLibrary.id)
                .with_for_update(read=True)
                .execution_options(populate_existing=True)
            ).all()
        }
        missing = sorted(lib_id for lib_id in added if lib_id not in found)
        if missing:
            db.rollback()
            raise ImageLibrariesNotFoundError(missing)
        archived = sorted(
            (found[lib_id] for lib_id in added if found[lib_id].is_archived),
            key=lambda lib: (lib.name, lib.id),
        )
        if archived:
            db.rollback()
            raise ArchivedImageLibrariesError([lib.name for lib in archived])
    removed = current - set(wanted)
    if removed:
        db.execute(
            delete(ProjectImageLibrary).where(
                ProjectImageLibrary.project_id == project_id,
                ProjectImageLibrary.library_id.in_(removed),
            )
        )
    created_at = now()
    for lib_id in added:
        db.add(ProjectImageLibrary(project_id=project_id, library_id=lib_id, created_at=created_at))
    detail = allowance_detail(current, wanted)
    if detail is not None:
        # 追加・削除がどちらもなければ記録しない
        record_audit(
            db, actor, "admin.project_image_libraries.update", project_id=project_id, detail=detail
        )
    commit_or_raise(db, PROJECT_IMAGE_LIBRARY_PRIMARY_KEY, ConcurrentChangeError)
    return list_project_image_libraries(db, project_id)


# ---- 例外 ----


class ImageLibraryNameTakenError(Exception):
    """画像ライブラリの名称がすでに使われている。"""


class LibraryImageNameTakenError(Exception):
    """同じライブラリに、同じ名前の画像がすでにある。"""


class LibraryImagesLimitError(Exception):
    """ライブラリの画像が上限（1,000 枚）に達している。"""


class LibraryImageNotRetryableError(Exception):
    """error でない画像の特徴を、やり直そうとした。"""


class LibraryImageNotFoundError(Exception):
    """画像が削除されていた。"""


class ImageLibrariesNotFoundError(Exception):
    """割り当てようとしたライブラリが存在しない。ids に存在しない ID（小さい順）を持つ。"""

    def __init__(self, ids: list[int]) -> None:
        super().__init__(ids)
        self.ids = ids


class ArchivedImageLibrariesError(Exception):
    """新しく割り当てようとしたライブラリがアーカイブ済み。names に名前（名前の順）を持つ。"""

    def __init__(self, names: list[str]) -> None:
        super().__init__(names)
        self.names = names


class ConcurrentChangeError(Exception):
    """同時に来たほかの設定と重なった。"""
