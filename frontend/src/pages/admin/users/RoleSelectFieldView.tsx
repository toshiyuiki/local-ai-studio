import SelectField, { type SelectOption } from '../../../components/ui/SelectField';
import type { UserRole } from '../../../services/admin/types';

export type RoleSelectFieldViewProps = {
  value: UserRole;
  /** 変えられないようにするか（自分自身のロールなど） */
  disabled?: boolean;
  onChange: (value: UserRole) => void;
};

const ROLE_OPTIONS: readonly SelectOption[] = [
  { value: 'user', label: '一般' },
  { value: 'admin', label: '管理者' },
];

// ロールの選択欄（ユーザーの追加・詳細で使う）
export default function RoleSelectFieldView({
  value,
  disabled,
  onChange,
}: RoleSelectFieldViewProps) {
  return (
    <SelectField
      label="ロール"
      name="role"
      options={ROLE_OPTIONS}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === 'admin' ? 'admin' : 'user')}
    />
  );
}
