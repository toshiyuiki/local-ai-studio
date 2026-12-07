"""API のエラーのメッセージ（detail）。

- ユーザー・プロジェクト・メンバー：20_api_auth_user_project.md の「5.」の
  「実装で決めた点」の表と同じ文言にする
- LLM の管理・会話（チャット）：21_api_llm_chat.md の「5.」「6.」と同じ文言にする
- ナレッジ・文書：22_api_rag.md の「7.」と同じ文言にする
- 画像生成モデル・LoRA の管理・画像生成：23_api_image.md の「7.」と同じ文言にする
- 画像ライブラリ・画像・画像検索：25_api_image_search.md の「8.」と同じ文言にする
- 3D モデル：26_api_model3d.md の「4.」「5.」と同じ文言にする
"""

USER_NOT_FOUND_DETAIL = "ユーザーが見つかりません"
# 参加していない・アーカイブされたプロジェクトも、存在を知らせないため同じ文言にする
PROJECT_NOT_FOUND_DETAIL = "プロジェクトが見つかりません"
MEMBER_NOT_FOUND_DETAIL = "メンバーが見つかりません"
SELF_LOCKOUT_DETAIL = "自分自身を無効にしたり、一般ユーザーにしたりすることはできません"
LAST_ADMIN_DETAIL = "有効な管理者がいなくなるため、変更できません"
LOGIN_ID_TAKEN_DETAIL = "このログイン ID はすでに使われています"
PROJECT_NAME_TAKEN_DETAIL = "このプロジェクト名はすでに使われています"
ALREADY_MEMBER_DETAIL = "このユーザーはすでにメンバーです"

# LLM の管理の API（21_api_llm_chat.md の「6.」）
OLLAMA_UNAVAILABLE_DETAIL = "Ollama に接続できません"
# 後ろに、Ollama にないモデルの名前を「、」でつないで付ける
LLM_MODELS_NOT_IN_OLLAMA_DETAIL = "Ollama にないモデルは許可できません："
# 同時に来たほかの設定と重なり、Ollama で確かめていないモデルを新しく許可することになったとき
LLM_MODELS_CONCURRENT_CHANGE_DETAIL = "ほかの変更と重なりました。もう一度保存してください"

# LLM のファイルからの取り込みと削除（21_api_llm_chat.md の「9.」）
LLM_IMPORT_BUSY_DETAIL = "ほかの取り込みが進んでいます。終わってからもう一度試してください"
# 後ろに名前を付ける
LLM_IMPORT_FILE_NOT_FOUND_DETAIL = "ファイルがありません："
LLM_IMPORT_FILE_READ_FAILED_DETAIL = "ファイルを読めませんでした："
LLM_MODEL_NAME_TAKEN_DETAIL = "同じ名前のモデルがすでにあります："
LLM_IMPORT_FAILED_DETAIL = "Ollama が取り込めませんでした："
LLM_NOT_COMPLETION_DETAIL = (
    "LLM として使えないモデルです（埋め込み専用など）。取り込みを取り消しました"
)
LLM_MODEL_NOT_FOUND_DETAIL = "LLM がありません："

# 会話（チャット）の API（21_api_llm_chat.md の「5.」「6.」）
FEATURE_DISABLED_DETAIL = "この機能はこのプロジェクトでは使えません"
# ほかのユーザーの会話・削除した会話も、存在を知らせないため同じ文言にする
CONVERSATION_NOT_FOUND_DETAIL = "会話が見つかりません"
LLM_MODEL_NOT_ALLOWED_DETAIL = "このモデルはこのプロジェクトでは使えません"
REPLY_IN_PROGRESS_DETAIL = "応答を作成中です。終わってから送ってください"
# ストリーミングの error の行の detail（Ollama に接続できないときは OLLAMA_UNAVAILABLE_DETAIL）
OLLAMA_MODEL_NOT_FOUND_DETAIL = "モデル「{model}」が Ollama にありません"
CHAT_REPLY_FAILED_DETAIL = "応答を作れませんでした"

# ナレッジ・文書の API（22_api_rag.md の「7.」）
KNOWLEDGE_BASE_NOT_FOUND_DETAIL = "ナレッジが見つかりません"
KNOWLEDGE_BASE_NAME_TAKEN_DETAIL = "このナレッジ名はすでに使われています"
# ほかのナレッジの文書も、同じ文言にする
DOCUMENT_NOT_FOUND_DETAIL = "文書が見つかりません"
UNSUPPORTED_DOCUMENT_TYPE_DETAIL = "登録できるのは .txt と .md のファイルだけです"
DOCUMENT_NAME_TAKEN_DETAIL = "同じ名前の文書がすでにあります"
DOCUMENT_NOT_RETRYABLE_DETAIL = "エラーになった文書だけやり直せます"
# 後ろに、存在しない ID を「、」でつないで付ける
KNOWLEDGE_BASES_NOT_FOUND_DETAIL = "存在しないナレッジがあります："
# 後ろに、アーカイブしたナレッジの名前を「、」でつないで付ける
KNOWLEDGE_BASES_ARCHIVED_DETAIL = "アーカイブしたナレッジは割り当てられません："
# 同時の設定と重なったとき（LLM の許可と同じ文言）
KNOWLEDGE_BASES_CONCURRENT_CHANGE_DETAIL = LLM_MODELS_CONCURRENT_CHANGE_DETAIL
# RAG の会話で、使えないナレッジを選んだ・使えなくなった（22_api_rag.md の「7.」）
KNOWLEDGE_BASE_NOT_AVAILABLE_DETAIL = "このナレッジはこのプロジェクトでは使えません"

# 画像生成モデル・LoRA の管理の API（23_api_image.md の「7.」）
COMFYUI_UNAVAILABLE_DETAIL = "ComfyUI に接続できません"
# 後ろに、ComfyUI にないモデル・LoRA の名前を「、」でつないで付ける
IMAGE_MODELS_NOT_IN_COMFYUI_DETAIL = "ComfyUI にないモデルは許可できません："
LORAS_NOT_IN_COMFYUI_DETAIL = "ComfyUI にない LoRA は許可できません："
# 同時の設定と重なったとき（LLM の許可と同じ文言）
IMAGE_ALLOWANCES_CONCURRENT_CHANGE_DETAIL = LLM_MODELS_CONCURRENT_CHANGE_DETAIL

# 画像生成の API（23_api_image.md の「7.」。画像生成が無効なときは FEATURE_DISABLED_DETAIL）
# ほかのユーザーの生成・削除した生成も、存在を知らせないため同じ文言にする
IMAGE_GENERATION_NOT_FOUND_DETAIL = "生成が見つかりません"
# ほかのユーザーの画像・削除した生成の画像も、同じ文言にする
GENERATED_IMAGE_NOT_FOUND_DETAIL = "画像が見つかりません"
IMAGE_MODEL_NOT_ALLOWED_DETAIL = "このモデルはこのプロジェクトでは使えません"
# 後ろに、許可していない LoRA の名前を「、」でつないで付ける
LORA_NOT_ALLOWED_DETAIL = "この LoRA はこのプロジェクトでは使えません："
IMAGE_GENERATIONS_LIMIT_DETAIL = "生成の待ちは 3 件までです。終わるまで待ってください"
IMAGE_GENERATION_NOT_CANCELABLE_DETAIL = "待ち・生成中の生成だけ取り消せます"
IMAGE_GENERATION_NOT_DELETABLE_DETAIL = "生成中は削除できません。取り消してから削除してください"

# 画像ライブラリ・画像の API（25_api_image_search.md の「8.」）
IMAGE_LIBRARY_NOT_FOUND_DETAIL = "画像ライブラリが見つかりません"
IMAGE_LIBRARY_NAME_TAKEN_DETAIL = "この画像ライブラリ名はすでに使われています"
# ほかのライブラリの画像・ready でない画像のサムネイルも、同じ文言にする
LIBRARY_IMAGE_NOT_FOUND_DETAIL = "画像が見つかりません"
LIBRARY_IMAGE_NAME_TAKEN_DETAIL = "同じ名前の画像がすでにあります"
LIBRARY_IMAGES_LIMIT_DETAIL = "1 つの画像ライブラリに登録できる画像は 1,000 枚までです"
LIBRARY_IMAGE_NOT_RETRYABLE_DETAIL = "エラーになった画像だけやり直せます"
UNSUPPORTED_IMAGE_TYPE_DETAIL = "登録できるのは JPEG・PNG・WebP の画像だけです"
IMAGE_TOO_LARGE_DETAIL = "画像は 10MB までです"
# 後ろに、存在しない ID を「、」でつないで付ける
IMAGE_LIBRARIES_NOT_FOUND_DETAIL = "存在しない画像ライブラリがあります："
# 後ろに、アーカイブした画像ライブラリの名前を「、」でつないで付ける
IMAGE_LIBRARIES_ARCHIVED_DETAIL = "アーカイブした画像ライブラリは割り当てられません："
# 同時の設定と重なったとき（LLM の許可と同じ文言）
IMAGE_LIBRARIES_CONCURRENT_CHANGE_DETAIL = LLM_MODELS_CONCURRENT_CHANGE_DETAIL

# image-embedder の呼び出し（25_api_image_search.md の「6.」「8.」。画像検索で使う）
IMAGE_EMBEDDER_UNAVAILABLE_DETAIL = "画像の特徴を作るサービスに接続できません"
INVALID_IMAGE_DETAIL = "画像として読み込めませんでした"
IMAGE_TOO_MANY_PIXELS_DETAIL = "画像の画素数が多すぎます（4,000 万画素まで）"
# 画像検索で、プロジェクトに割り当てた、アーカイブしていないライブラリでない（「6.」）
IMAGE_LIBRARY_NOT_AVAILABLE_DETAIL = "この画像ライブラリは使えません"

# 3D モデルの API（26_api_model3d.md の「4.」「5.」。
# 3D モデルが無効なときは FEATURE_DISABLED_DETAIL）
# ほかのユーザーの 3D モデル・削除した 3D モデルも、存在を知らせないため同じ文言にする
MODEL3D_ITEM_NOT_FOUND_DETAIL = "3D モデルが見つかりません"
FORMA_RUNNER_UNAVAILABLE_DETAIL = "3D モデルを作るサービスに接続できません"
# 作成で forma-runner が 400 を返したとき（code ごと）。{message} は Forma のエラーの文、
# {seconds}・{megabytes} は設定値（FORMA_TIME_LIMIT_SEC・FORMA_MAX_OUTPUT_MB）
MODEL3D_SCRIPT_ERROR_DETAIL = "台本にエラーがあります：{message}"
MODEL3D_LOAD_NOT_ALLOWED_DETAIL = "load・import は使えません（ファイルの読み込みはできません）"
MODEL3D_TIMEOUT_DETAIL = (
    "計算が {seconds} 秒以内に終わりませんでした。"
    "くり抜き（cut）の数を減らすなど、台本を軽くしてください"
)
MODEL3D_TOO_LARGE_DETAIL = (
    "できた 3D モデルが大きすぎます（{megabytes}MB まで）。"
    "分割数（segs）や細分化（subsurf）を減らしてください"
)
MODEL3D_CRASHED_DETAIL = (
    "3D モデルを作れませんでした（計算が異常終了しました。メモリの上限を超えた可能性があります）"
)

# 効果音の API（27_api_sound.md の「6.」。効果音が無効なときは FEATURE_DISABLED_DETAIL。
# 生成の文言は画像生成と同じ）
SOUND_GENERATION_NOT_FOUND_DETAIL = IMAGE_GENERATION_NOT_FOUND_DETAIL
# 完了していない生成の音も、同じ文言にする
SOUND_AUDIO_NOT_FOUND_DETAIL = "音が見つかりません"
SOUND_GENERATIONS_LIMIT_DETAIL = IMAGE_GENERATIONS_LIMIT_DETAIL
SOUND_GENERATION_NOT_CANCELABLE_DETAIL = IMAGE_GENERATION_NOT_CANCELABLE_DETAIL
SOUND_GENERATION_NOT_DELETABLE_DETAIL = IMAGE_GENERATION_NOT_DELETABLE_DETAIL

# ボイスの API（28_api_voice.md の「6.」。ボイスが無効なときは FEATURE_DISABLED_DETAIL。
# 生成・音の文言は効果音と同じ）
VOICE_GENERATION_NOT_FOUND_DETAIL = SOUND_GENERATION_NOT_FOUND_DETAIL
VOICE_AUDIO_NOT_FOUND_DETAIL = SOUND_AUDIO_NOT_FOUND_DETAIL
VOICE_GENERATIONS_LIMIT_DETAIL = SOUND_GENERATIONS_LIMIT_DETAIL
VOICE_GENERATION_NOT_CANCELABLE_DETAIL = SOUND_GENERATION_NOT_CANCELABLE_DETAIL
VOICE_GENERATION_NOT_DELETABLE_DETAIL = SOUND_GENERATION_NOT_DELETABLE_DETAIL
# 作成で、声・スタイルが voice の一覧にないとき（400）
VOICE_NOT_FOUND_DETAIL = "声「{voice}」が見つかりません"
VOICE_STYLE_NOT_FOUND_DETAIL = "声「{voice}」にスタイル「{style}」がありません"
VOICE_UNAVAILABLE_DETAIL = "ボイスのサービスに接続できません"
