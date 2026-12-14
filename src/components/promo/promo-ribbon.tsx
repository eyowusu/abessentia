'use client';

import Link from 'next/link';
import { Gift, Sparkles, Tag, Truck } from 'lucide-react';
import { formatPromoDate } from '@/lib/promo';
import { usePromo } from './promo-provider';

/**
 * Scrolling announcement strip for the site-wide promo, shown on every page
 * directly under the navigation. Renders nothing when no promo is running.
 */
export function PromoRibbon() {
  const promo = usePromo();
  if (!promo) return null;

  const ends = promo.expiresOn ? formatPromoDate(promo.expiresOn) : '';
  const messages = [
    { icon: Gift, text: promo.label },
    { icon: Tag, text: `${promo.percent}% off everything` },
    ...(ends ? [{ icon: Sparkles, text: `Ends ${ends}` }] : []),
    { icon: Truck, text: 'Delivery fee communicated after your order' },
  ];

  // Two identical halves side by side; the track slides left by exactly one half
  // and restarts, which reads as an endless loop. Each half repeats the messages
  // so it is wider than any screen.
  const half = (hidden: boolean) => (
    <div className="flex shrink-0 items-center" aria-hidden={hidden || undefined}>
      {Array.from({ length: 4 }).flatMap((_, repeat) =>
        messages.map((message, index) => (
          <span
            key={`${repeat}-${index}`}
            className="flex items-center gap-2 px-6 text-xs sm:text-sm font-semibold tracking-wide whitespace-nowrap"
          >
            <message.icon className="w-4 h-4 text-primary-light" />
            {message.text}
          </span>
        ))
      )}
    </div>
  );

  return (
    <Link
      href="/products"
      aria-label={`${promo.label}: ${promo.percent}% off everything${ends ? `, ends ${ends}` : ''}. Shop now.`}
      className="promo-ribbon block overflow-hidden bg-gradient-to-r from-secondary-dark via-secondary to-secondary-dark text-white py-2.5"
    >
      <div className="promo-ribbon-track flex w-max">
        {half(false)}
        {half(true)}
      </div>
    </Link>
  );
}
