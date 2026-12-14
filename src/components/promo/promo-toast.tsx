'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, X } from 'lucide-react';
import { formatPromoDate } from '@/lib/promo';
import { usePromo } from './promo-provider';

const DISMISSED_KEY = 'ab-essentia-promo-toast-dismissed';
const SHOW_AFTER_MS = 2500;

// Never interrupt someone who is already buying or has just paid.
const QUIET_PATHS = ['/cart', '/checkout'];

/**
 * Promo card that slides in at the bottom corner a moment after the page loads.
 * Dismissing it (or following it) keeps it away for the rest of the browser
 * session. Renders nothing when no promo is running.
 */
export function PromoToast() {
  const promo = usePromo();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const active = !!promo;
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      try {
        if (sessionStorage.getItem(DISMISSED_KEY)) return;
      } catch {
        // Storage blocked (private mode): show it, it just cannot be remembered.
      }
      setOpen(true);
    }, SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [active]);

  const dismiss = () => {
    setOpen(false);
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {}
  };

  // The homepage already carries the ribbon, the hero countdown and the video
  // spotlight - a fourth announcement there is noise, not emphasis.
  if (
    !promo ||
    !open ||
    pathname === '/' ||
    QUIET_PATHS.some((path) => pathname.startsWith(path))
  )
    return null;

  const ends = promo.expiresOn ? formatPromoDate(promo.expiresOn) : '';

  return (
    <aside
      role="status"
      aria-label={promo.label}
      className="promo-toast fixed z-40 bottom-4 inset-x-4 sm:inset-x-auto sm:left-6 sm:bottom-6 sm:w-[23rem]"
    >
      <div className="relative overflow-hidden rounded-3xl bg-white border border-border shadow-2xl">
        <div className="h-1.5 bg-gradient-to-r from-secondary via-primary to-primary-light" />
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="absolute top-4 right-3 w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-muted transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-5 flex gap-4">
          <div className="promo-badge-pulse shrink-0 w-16 h-16 rounded-full bg-gradient-to-br from-primary-light via-primary to-primary-dark text-white flex flex-col items-center justify-center shadow-lg shadow-primary/30">
            <span className="text-xl font-extrabold leading-none">{promo.percent}%</span>
            <span className="text-[10px] font-bold tracking-widest">OFF</span>
          </div>

          <div className="min-w-0 pr-6">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-secondary">
              {promo.label}
            </p>
            <p className="mt-0.5 text-base font-bold text-foreground leading-snug">
              {promo.percent}% off everything{ends ? ` until ${ends}` : ''}
            </p>
            <p className="mt-1 text-xs text-gray-500 leading-relaxed">
              Sale prices are already shown on every product. Delivery fee is
              communicated after your order.
            </p>
            <Link
              href="/products"
              onClick={dismiss}
              className="group mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-secondary hover:bg-secondary-dark text-white text-xs font-semibold transition-colors"
            >
              Shop the sale
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>
      </div>
    </aside>
  );
}
