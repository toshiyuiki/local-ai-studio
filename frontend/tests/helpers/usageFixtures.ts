import type { UsageReport, UsageRow } from '../../src/services/usage/types';

// 利用量のテストで使うデータ（24_api_usage_audit.md の「2.」の JSON の例の形）

/** 利用量の1行 */
export const USAGE_ROW: UsageRow = {
  project_id: 1,
  project_name: 'サンプルプロジェクト',
  user_id: 2,
  login_id: 'taro',
  display_name: '山田太郎',
  chat_messages: 12,
  rag_messages: 3,
  prompt_tokens: 5400,
  completion_tokens: 2100,
  image_generations: 4,
  images: 6,
};

/** 利用量の応答（1行） */
export const USAGE_REPORT: UsageReport = {
  rows: [USAGE_ROW],
  total: {
    chat_messages: 12,
    rag_messages: 3,
    prompt_tokens: 5400,
    completion_tokens: 2100,
    image_generations: 4,
    images: 6,
  },
};

/** 行がない利用量の応答 */
export const EMPTY_USAGE_REPORT: UsageReport = {
  rows: [],
  total: {
    chat_messages: 0,
    rag_messages: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    image_generations: 0,
    images: 0,
  },
};
