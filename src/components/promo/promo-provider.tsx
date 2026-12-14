'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import type { ActivePromo } from '@/lib/promo';

const PromoContext = createContext<ActivePromo | null>(null);

/**
 * Makes the site-wide promo available to every client component.
 *
 * `initial` is what the server resolved when it rendered the page, so sale
 * prices and the promo ads are in the first paint. But pages are cached (some
 * for five minutes, fully static ones until the next deploy), so that value can
 * predate the promo starting or outlive it ending - the live status is fetched
 * once on load and replaces it either way.
 *
 * Everything this drives is a preview: the discount actually charged is
 * recomputed by /api/paystack/initiate.
 */
export function PromoProvider({
  initial,
  children,
}: {
  initial: ActivePromo | null;
  children: React.ReactNode;
}) {
  const [promo, setPromo] = useState<ActivePromo | null>(initial);

  useEffect(() => {
    let cancelled = false;
    axios
      .get('/api/coupon/validate')
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        setPromo(
          data?.active
            ? {
                percent: Number(data.percent),
                label: String(data.label),
                expiresOn: data.expires_on || undefined,
              }
            : null
        );
      })
      // A failed status check keeps the server-rendered value: checkout prices
      // authoritatively regardless.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return <PromoContext.Provider value={promo}>{children}</PromoContext.Provider>;
}

/** The active site-wide promo, or null when none is running. */
export function usePromo(): ActivePromo | null {
  return useContext(PromoContext);
}
