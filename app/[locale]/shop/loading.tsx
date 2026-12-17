import { createTranslator } from '../../../lib/i18n';

/** Instant feedback while the server renders the catalogue. */
export default function ShopLoading() {
  const t = createTranslator('fr');
  return (
    <>
      <div className="container page-head">
        <p className="eyebrow">{t('homeEyebrow')}</p>
        <h1 className="display">{t('shopTitle')}</h1>
        <p className="lede">{t('shopSubtitle')}</p>
      </div>
      <div className="container shop-layout" aria-busy="true" aria-live="polite">
        <aside className="filter-panel">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton skeleton-line" style={{ height: 26 }} />)}
        </aside>
        <div>
          <div className="shop-toolbar">
            <span className="spinner" aria-hidden="true" />
            <span className="muted">{t('loading')}</span>
          </div>
          <div className="product-grid">
            {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton skeleton-card" />)}
          </div>
        </div>
      </div>
    </>
  );
}
