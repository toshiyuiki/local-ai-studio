"""モデルの基底クラス。"""

from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase

# 制約・インデックスの名前の付け方。
# マイグレーションと名前を揃え、autogenerate で差分が出ないようにする
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """すべてのモデルの基底クラス。"""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


# ID の列（bigint）の最大値。これを超える値で問い合わせると DB のエラー（500）になるため、
# API の入力（パスの ID など）の範囲の確認に使う
BIGINT_MAX = 2**63 - 1
