'use client';

import { useEffect, useState } from 'react';
import { Gift } from 'lucide-react';
import { formatPromoDate, promoEndsAt } from '@/lib/promo';
import { usePromo } from './promo-provider';

export function Countdown({ endsAt }: { endsAt: Date }) {
  // The clock is only known in the browser, so nothing is rendered until the
  // first tick - rendering a time on the server would mismatch on hydration.
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  if (now === null) return <div className="h-[4.25rem]" aria-hidden="true" />;

  const remaining = Math.max(0, Math.floor((endsAt.getTime() - now) / 1000));
  const units = [
    { label: 'Days', value: Math.floor(remaining / 86400) },
    { label: 'Hours', value: Math.floor((remaining % 86400) / 3600) },
    { label: 'Mins', value: Math.floor((remaining % 3600) / 60) },
    { label: 'Secs', value: remaining % 60 },
  ];

  return (
    <div className="flex items-center gap-2 sm:gap-3" role="timer" aria-label="Time left in the sale">
      {units.map((unit) => (
        <div
          key={unit.label}
          className="w-16 sm:w-[4.5rem] h-[4.25rem] rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 flex flex-col items-center justify-center"
        >
          <span className="text-2xl font-bold text-white tabular-nums leading-none">
            {String(unit.value).padStart(2, '0')}
          </span>
          <span className="mt-1.5 text-[10px] font-semibold uppercase tracking-widest text-white/70">
            {unit.label}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The hero's top badge. While the site-wide promo runs it becomes the sale
 * announcement with a live countdown; otherwise it renders `children` (the
 * regular brand badge) untouched.
 */
export function HeroPromo({ children }: { children: React.ReactNode }) {
  const promo = usePromo();
  if (!promo) return <>{children}</>;

  const ends = promo.expiresOn ? formatPromoDate(promo.expiresOn) : '';

  return (
    <div className="space-y-4">
      <div className="promo-shine relative overflow-hidden inline-flex items-center gap-2 pl-2 pr-4 py-1.5 rounded-full bg-gradient-to-r from-primary-dark via-primary to-primary-light text-white text-xs sm:text-sm font-bold tracking-wide uppercase shadow-lg shadow-primary/30">
        <span className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center">
          <Gift className="w-4 h-4" />
        </span>
        {promo.label} &middot; {promo.percent}% off everything
      </div>
      {promo.expiresOn && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-white/70">
            Offer ends {ends} &mdash; time left
          </p>
          <Countdown endsAt={promoEndsAt(promo.expiresOn)} />
        </div>
      )}
    </div>
  );
}
