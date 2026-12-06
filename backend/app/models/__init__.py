"""テーブルの定義（モデル）。

モデルを追加したら、Alembic が検出できるようにここで import する。
"""

from app.models.audit import AuditLog
from app.models.chat import Conversation, Message, MessageSource
from app.models.image import GeneratedImage, ImageGeneration, ProjectImageModel, ProjectLora
from app.models.image_library import ImageLibrary, LibraryImage, ProjectImageLibrary
from app.models.knowledge import Document, DocumentChunk, KnowledgeBase, ProjectKnowledgeBase
from app.models.llm import ProjectLlmModel
from app.models.model3d import Model3dItem
from app.models.project import Project, ProjectMember
from app.models.session import UserSession
from app.models.sound import SoundGeneration
from app.models.user import User
from app.models.voice import VoiceGeneration

__all__ = [
    "AuditLog",
    "Conversation",
    "Document",
    "DocumentChunk",
    "GeneratedImage",
    "ImageGeneration",
    "ImageLibrary",
    "KnowledgeBase",
    "LibraryImage",
    "Message",
    "MessageSource",
    "Model3dItem",
    "Project",
    "ProjectImageLibrary",
    "ProjectImageModel",
    "ProjectKnowledgeBase",
    "ProjectLlmModel",
    "ProjectLora",
    "ProjectMember",
    "SoundGeneration",
    "User",
    "UserSession",
    "VoiceGeneration",
]
