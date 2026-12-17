/** Instant feedback while a product page is rendered on the server. */
export default function ProductLoading() {
  return (
    <div className="container" aria-busy="true">
      <div className="breadcrumbs">
        <div className="skeleton skeleton-line" style={{ width: 180, height: 14 }} />
      </div>
      <div className="product-detail">
        <div className="skeleton" style={{ aspectRatio: '1 / 1', borderRadius: 'var(--radius-lg)' }} />
        <div className="detail-info">
          <div className="skeleton skeleton-line" style={{ width: 120 }} />
          <div className="skeleton skeleton-line" style={{ width: '78%', height: 34 }} />
          <div className="skeleton skeleton-line" style={{ width: '92%' }} />
          <div className="skeleton skeleton-line" style={{ width: '64%', height: 28 }} />
          <div className="skeleton" style={{ height: 44, width: 260, borderRadius: 'var(--radius-pill)' }} />
        </div>
      </div>
    </div>
  );
}
