import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SystemStatusView from '../../../../src/pages/admin/system-status/SystemStatusView';

describe('SystemStatusView', () => {
  it('確認中は「確認中…」を表示する', () => {
    render(<SystemStatusView health={{ loading: true }} />);

    expect(screen.getByRole('heading', { level: 1, name: 'システムの状態' })).toBeInTheDocument();
    expect(screen.getByText('確認中…')).toBeInTheDocument();
    expect(screen.queryByTestId('health-backend')).not.toBeInTheDocument();
  });

  it('backend と DB の状態を表示する。エラーがなければ alert は出さない', () => {
    render(
      <SystemStatusView
        health={{ loading: false, backend: '正常', db: '正常', errorMessage: null }}
      />,
    );

    expect(screen.getByTestId('health-backend')).toHaveTextContent('正常');
    expect(screen.getByTestId('health-db')).toHaveTextContent('正常');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('エラーのメッセージを表示する', () => {
    render(
      <SystemStatusView
        health={{ loading: false, backend: '異常', db: '不明', errorMessage: 'API エラー（502）' }}
      />,
    );

    expect(screen.getByTestId('health-backend')).toHaveTextContent('異常');
    expect(screen.getByTestId('health-db')).toHaveTextContent('不明');
    expect(screen.getByRole('alert')).toHaveTextContent('502');
  });
});
