// プロジェクトの詳細の許可・割り当ての区画（LLM・画像生成モデル・LoRA・ナレッジ・画像ライブラリ）で共通に使う Model

/** 2つの集まり（ID・名前）が同じか（並び順は問わない）。チェックを変えたかの判定に使う */
export function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  return a.size === b.size && [...a].every((item) => b.has(item));
}
