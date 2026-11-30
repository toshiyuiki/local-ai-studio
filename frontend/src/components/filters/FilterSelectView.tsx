import SelectField, { type SelectOption } from '../ui/SelectField';

/** 絞り込みの選択欄の値と選択肢 */
export type SelectFilter = {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
};

// 絞り込みの選択欄（利用状況・操作ログの画面で共通に使う）
export default function FilterSelectView({
  label,
  filter,
}: {
  label: string;
  filter: SelectFilter;
}) {
  return (
    <SelectField
      label={label}
      value={filter.value}
      options={filter.options}
      onChange={(e) => filter.onChange(e.target.value)}
    />
  );
}
