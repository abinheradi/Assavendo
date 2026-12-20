'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Package, Play, X } from 'lucide-react';
import { playbackUrl } from '../../lib/media/playback';
import { isVideoUrl } from '../../lib/media/public-image';

function isVideo(src: string) {
  return isVideoUrl(src);
}

/**
 * Product media: thumbnails actually drive the big picture, and clicking the big picture opens it
 * full screen. A buyer who clicks a photo must see that photo — the previous version rendered the
 * thumbnails as decorations, which read as a broken shop.
 */
export function ProductGallery({
  title,
  image,
  gallery,
  locale,
}: {
  title: string;
  image: string | null;
  gallery: string[];
  locale: 'fr' | 'en';
}) {
  const media = useMemo(() => {
    /* Pictures from a supplier CDN arrive as our own `/api/media/image?id=…` path: requiring an
       absolute http(s) URL used to throw every one of them away and leave an empty frame. */
    const list = [image, ...gallery].filter(
      (url): url is string => typeof url === 'string' && (/^https?:\/\/\S+$/i.test(url) || /^\/\S+$/.test(url)),
    );
    return Array.from(new Set(list));
  }, [image, gallery]);

  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const count = media.length;
  const current = count ? media[Math.min(index, count - 1)] : null;

  const go = useCallback(
    (step: number) => setIndex((i) => (count ? (i + step + count) % count : 0)),
    [count],
  );

  useEffect(() => {
    if (!zoom) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setZoom(false);
      if (event.key === 'ArrowLeft') go(-1);
      if (event.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom, go]);

  if (!current) {
    return (
      <div className="detail-media">
        <span className="product-placeholder"><Package size={54} /></span>
      </div>
    );
  }

  const label = locale === 'fr' ? 'Agrandir la photo' : 'Enlarge the photo';

  return (
    <div className="gallery">
      <div className={`detail-media gallery-main${isVideo(current) ? ' is-video' : ''}`}>
        {isVideo(current) ? (
          <video src={playbackUrl(current)} controls playsInline preload="metadata" aria-label={title} />
        ) : (
          <button type="button" className="gallery-open" onClick={() => setZoom(true)} aria-label={label} title={label}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={current} alt={title} width={960} height={960} decoding="async" />
          </button>
        )}

        {count > 1 && (
          <>
            <button type="button" className="gallery-nav gallery-prev" onClick={() => go(-1)} aria-label={locale === 'fr' ? 'Média précédent' : 'Previous media'}>
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button type="button" className="gallery-nav gallery-next" onClick={() => go(1)} aria-label={locale === 'fr' ? 'Média suivant' : 'Next media'}>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            <span className="gallery-counter">{index + 1} / {count}</span>
          </>
        )}
      </div>

      {count > 1 && (
        <div className="gallery-thumbs" role="list">
          {media.map((src, i) => (
            <button
              key={src}
              type="button"
              role="listitem"
              className={`gallery-thumb${i === index ? ' is-active' : ''}`}
              aria-current={i === index ? 'true' : undefined}
              aria-label={`${title} — ${i + 1}`}
              onClick={() => setIndex(i)}
            >
              {isVideo(src) ? (
                <>
                  <video src={playbackUrl(src)} muted preload="metadata" aria-hidden="true" />
                  <span className="gallery-play"><Play size={14} aria-hidden="true" /></span>
                </>
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={src} alt={`${title} — ${i + 1}`} width={160} height={160} loading="lazy" decoding="async" />
              )}
            </button>
          ))}
        </div>
      )}

      {zoom && (
        <div className="gallery-lightbox" role="dialog" aria-modal="true" aria-label={title} onClick={() => setZoom(false)}>
          <button type="button" className="lightbox-close" onClick={() => setZoom(false)} aria-label={locale === 'fr' ? 'Fermer' : 'Close'}>
            <X size={22} aria-hidden="true" />
          </button>
          {count > 1 && (
            <button
              type="button"
              className="gallery-nav lightbox-prev"
              onClick={(e) => { e.stopPropagation(); go(-1); }}
              aria-label={locale === 'fr' ? 'Média précédent' : 'Previous media'}
            >
              <ChevronLeft size={26} aria-hidden="true" />
            </button>
          )}
          {isVideo(current) ? (
            <video src={playbackUrl(current)} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={current} alt={title} width={1280} height={1280} onClick={(e) => e.stopPropagation()} />
          )}
          {count > 1 && (
            <button
              type="button"
              className="gallery-nav lightbox-next"
              onClick={(e) => { e.stopPropagation(); go(1); }}
              aria-label={locale === 'fr' ? 'Média suivant' : 'Next media'}
            >
              <ChevronRight size={26} aria-hidden="true" />
            </button>
          )}
          <span className="lightbox-counter">{index + 1} / {count}</span>
        </div>
      )}
    </div>
  );
}
