import CheckboxField from '../../../components/ui/CheckboxField';
import type { FeatureKey } from '../../../services/projects/types';

/** 機能のチェックボックス 1つ分 */
export type FeatureCheckbox = {
  key: FeatureKey;
  label: string;
  checked: boolean;
};

export type FeatureCheckboxesViewProps = {
  /** 機能（チャット → 画像生成 → RAG → 画像検索の順） */
  features: readonly FeatureCheckbox[];
  onChange: (key: FeatureKey, value: boolean) => void;
};

// 有効な機能のチェックボックス（プロジェクトの追加・詳細で使う）
export default function FeatureCheckboxesView({ features, onChange }: FeatureCheckboxesViewProps) {
  return (
    <fieldset className="form-fieldset">
      <legend className="form-field__label">有効な機能</legend>
      {features.map((feature) => (
        <CheckboxField
          key={feature.key}
          label={feature.label}
          name={`feature_${feature.key}`}
          checked={feature.checked}
          onChange={(e) => onChange(feature.key, e.target.checked)}
        />
      ))}
    </fieldset>
  );
}
