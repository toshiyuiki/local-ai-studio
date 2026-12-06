import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PAGE_LOAD_FAILED_MESSAGE, lazyPage } from '../../src/components/LazyPage';

/** あとで結果を返す読み込み */
function deferredLoad() {
  let resolve: (module: { default: () => React.JSX.Element }) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<{ default: () => React.JSX.Element }>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { load: () => promise, resolve, reject };
}

function TestPage() {
  return <h1>テストの画面</h1>;
}

describe('lazyPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('読み込んでいる間は「読み込み中…」を出し、読み込んだら画面を出す', async () => {
    const { load, resolve } = deferredLoad();
    const Page = lazyPage(load);
    render(<Page />);

    expect(screen.getByRole('status')).toHaveTextContent('読み込み中…');

    resolve({ default: TestPage });

    expect(await screen.findByRole('heading', { name: 'テストの画面' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('読み込めないときは「画面を読み込めませんでした」を出し、「再読み込み」でページ全体を読み込み直す', async () => {
    // 読み込みの失敗は React がエラーとして出力するので、テストの出力から外す
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });
    const { load, reject } = deferredLoad();
    const Page = lazyPage(load);
    render(<Page />);

    reject(new TypeError('Failed to fetch dynamically imported module'));

    expect(await screen.findByText(PAGE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '再読み込み' }));
    expect(reload).toHaveBeenCalled();
  });

  it('ほかの画面へ移ったら、失敗の表示を捨てて、その画面を読み込む', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = deferredLoad();
    const FailingPage = lazyPage(failing.load);
    const OtherPage = lazyPage(() => Promise.resolve({ default: TestPage }));
    const { rerender } = render(<FailingPage />);
    failing.reject(new TypeError('Failed to fetch dynamically imported module'));
    expect(await screen.findByText(PAGE_LOAD_FAILED_MESSAGE)).toBeInTheDocument();

    rerender(<OtherPage />);

    expect(await screen.findByRole('heading', { name: 'テストの画面' })).toBeInTheDocument();
    expect(screen.queryByText(PAGE_LOAD_FAILED_MESSAGE)).not.toBeInTheDocument();
  });
});
