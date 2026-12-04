import { Component, type ReactNode } from 'react';

/** Bir sayfa hata verirse uygulamanın geri kalanı (oynatıcı, menü) çalışmaya devam eder. */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('Sayfa görüntülenemedi:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="mx-4 mt-10 rounded-xl bg-white/[0.03] px-6 py-12 text-center sm:mx-9" role="alert">
        <p className="text-sm text-asio-muted">Bu sayfa açılamadı.</p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="mt-4 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-asio-text hover:bg-white/[0.13]"
        >
          Tekrar dene
        </button>
      </div>
    );
  }
}

/** Sayfa kodu yüklenirken boş ekran yerine gösterilir. */
export function PageLoading() {
  return (
    <div className="space-y-3 px-4 pt-8 sm:px-9" aria-busy="true" aria-label="Yükleniyor">
      <div className="h-8 w-48 rounded bg-white/[0.07]" />
      <div className="h-4 w-72 rounded bg-white/[0.05]" />
      <div className="h-40 w-full rounded-xl bg-white/[0.04]" />
    </div>
  );
}
