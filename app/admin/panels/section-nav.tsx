'use client';

import { useEffect, useMemo, useState } from 'react';

export interface SectionNavItem {
  /** DOM id of the block to scroll to. */
  id: string;
  label: string;
  /** Small counter or state shown after the label (number of rows, alert, …). */
  hint?: string | number | null;
  /** Draws the item as an alert (blocked step, failure…). */
  tone?: 'default' | 'warn';
}

/**
 * Floating section menu for long admin pages.
 *
 * Panels like « Aperçu », « Produits » or « Automatisation IA » stack many cards; without a menu
 * the operator scrolls the whole page to reach one block. This bar sticks under the top bar,
 * follows the scroll (scroll-spy) and jumps to the block that was clicked.
 */
export function SectionNav({
  items,
  label,
  ariaLabel,
  onSelect,
}: {
  items: SectionNavItem[];
  label?: string;
  ariaLabel?: string;
  /** Called on every jump: a panel can react by opening the block it scrolls to. */
  onSelect?: (id: string) => void;
}) {
  const ids = useMemo(() => items.map((item) => item.id).join('|'), [items]);
  const [active, setActive] = useState(items[0]?.id ?? '');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const nodes = items
      .map((item) => document.getElementById(item.id))
      .filter((node): node is HTMLElement => Boolean(node));
    if (!nodes.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-130px 0px -55% 0px', threshold: [0, 0.25, 1] },
    );
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  if (items.length < 2) return null;

  const jump = (id: string) => {
    const node = document.getElementById(id);
    if (!node) return;
    const top = node.getBoundingClientRect().top + window.scrollY - 118;
    window.scrollTo({ top, behavior: 'smooth' });
    setActive(id);
    onSelect?.(id);
  };

  return (
    <nav className="adm-anchor-nav" aria-label={ariaLabel ?? label ?? 'Sections'}>
      {label && <span className="adm-anchor-label">{label}</span>}
      <div className="adm-anchor-track">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`adm-anchor${active === item.id ? ' is-on' : ''}${item.tone === 'warn' ? ' is-warn' : ''}`}
            aria-current={active === item.id ? 'true' : undefined}
            onClick={() => jump(item.id)}
          >
            <span>{item.label}</span>
            {item.hint !== undefined && item.hint !== null && item.hint !== '' && (
              <span className="adm-anchor-count">{item.hint}</span>
            )}
          </button>
        ))}
      </div>
    </nav>
  );
}

/** Anchor target: keeps a block reachable from the floating menu with the right scroll margin. */
export function SectionAnchor({ id, children }: { id: string; children: React.ReactNode }) {
  return <div id={id} className="adm-anchor-target">{children}</div>;
}
