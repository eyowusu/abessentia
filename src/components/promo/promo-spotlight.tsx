'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Play, Snowflake, Tag, Truck, Volume2, VolumeX } from 'lucide-react';
import { formatPromoDate, promoEndsAt } from '@/lib/promo';
import { usePromo } from './promo-provider';
import { Countdown } from './hero-promo';

const VIDEO_SRC = '/videos/christmas-sale.mp4';
const POSTER_SRC = '/videos/christmas-sale-poster.jpg';

/**
 * The sale spotlight on the homepage: the announcement video next to the live
 * countdown and a working shop button, on a Christmas-red band that echoes the
 * video's own palette. Like the other promo ads it renders nothing once the
 * promo ends, so the section never outlives the sale.
 *
 * Playback manners: autoplays muted and inline only when the visitor allows
 * motion and is not saving data, and pauses itself while scrolled out of view.
 * Otherwise it rests on the poster frame behind a play button - and because
 * that play is a user gesture, it can start with sound.
 */
export function PromoSpotlight() {
  const promo = usePromo();
  const videoRef = useRef<HTMLVideoElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  // null = not decided yet (first paint, server or client). Deciding in an
  // effect avoids a hydration mismatch: the server cannot know these things.
  const [autoplay, setAutoplay] = useState<boolean | null>(null);
  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const saveData = !!conn?.saveData;
    const allowed = !reduceMotion && !saveData;
    setAutoplay(allowed);
    if (allowed) setStarted(true);
  }, []);

  // Only autoplay while the section is actually on screen: playing a hidden
  // video burns the visitor's data for nothing.
  useEffect(() => {
    if (!autoplay || !sectionRef.current) return;
    const video = videoRef.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!video) return;
        if (entry.isIntersecting) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      },
      { threshold: 0.25 }
    );
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, [autoplay]);

  if (!promo) return null;

  const ends = promo.expiresOn ? formatPromoDate(promo.expiresOn) : '';

  const playWithSound = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    setMuted(false);
    video.play().catch(() => {});
    setStarted(true);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  return (
    <section
      ref={sectionRef}
      aria-label={`${promo.label} announcement`}
      className="relative overflow-hidden bg-gradient-to-br from-[#4c0519] via-[#881337] to-[#4c0519] px-4 sm:px-6 lg:px-8 py-14 sm:py-20"
    >
      {/* Quiet snowfall texture: static, so it costs no data and no motion. */}
      <Snowflake className="absolute top-10 left-[8%] w-8 h-8 text-white/10" aria-hidden="true" />
      <Snowflake className="absolute top-1/3 right-[12%] w-12 h-12 text-white/10 rotate-12" aria-hidden="true" />
      <Snowflake className="absolute bottom-12 left-[42%] w-6 h-6 text-white/10 -rotate-12" aria-hidden="true" />
      <Snowflake className="absolute bottom-1/4 right-[38%] w-5 h-5 text-white/10 rotate-45" aria-hidden="true" />

      <div className="relative max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
        {/* The announcement video in a framed card. */}
        <div className="mx-auto w-full max-w-[22rem] sm:max-w-[24rem]">
          <div className="relative rounded-3xl overflow-hidden shadow-2xl shadow-black/50 ring-1 ring-white/20 rotate-[-1.5deg] hover:rotate-0 transition-transform duration-500">
            <video
              ref={videoRef}
              src={VIDEO_SRC}
              poster={POSTER_SRC}
              muted
              loop
              playsInline
              autoPlay={autoplay === true}
              preload={autoplay ? 'auto' : 'none'}
              aria-label={`${promo.label}: ${promo.percent}% off all products${ends ? ` until ${ends}` : ''}`}
              className="block w-full aspect-[480/592] object-cover bg-black"
            />

            {/* Resting state: a big play button over the poster. */}
            {autoplay === false && !started && (
              <button
                type="button"
                onClick={playWithSound}
                aria-label="Play the sale announcement video"
                className="absolute inset-0 flex items-center justify-center bg-black/30 hover:bg-black/20 transition-colors group"
              >
                <span className="w-16 h-16 rounded-full bg-white/95 text-[#881337] flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform">
                  <Play className="w-7 h-7 ml-1" fill="currentColor" />
                </span>
              </button>
            )}

            {/* Sound toggle once playing (the video has music). */}
            {started && (
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute the video' : 'Mute the video'}
                className="absolute bottom-3 right-3 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 transition-colors"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>

        {/* Copy, countdown and the button that actually takes you shopping. */}
        <div className="text-center lg:text-left space-y-6">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary-light">
            <Tag className="w-4 h-4" />
            {promo.label}
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold text-white leading-tight text-balance">
            {promo.percent}% off every single product
          </h2>
          <p className="text-white/80 text-lg leading-relaxed max-w-lg mx-auto lg:mx-0">
            Sale prices are already shown across the store
            {ends ? ` — but only until ${ends}` : ''}. No code needed.
          </p>

          {promo.expiresOn && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-widest text-white/60">
                Time left
              </p>
              <div className="flex justify-center lg:justify-start">
                <Countdown endsAt={promoEndsAt(promo.expiresOn)} />
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center gap-4 justify-center lg:justify-start pt-2">
            <Link href="/products">
              <span className="promo-shine relative overflow-hidden inline-flex items-center gap-2 px-7 py-3.5 rounded-full bg-gradient-to-r from-primary-dark via-primary to-primary-light text-white font-bold shadow-lg shadow-primary/40 hover:scale-[1.03] transition-transform">
                Shop the sale
                <ArrowRight className="w-5 h-5" />
              </span>
            </Link>
            <span className="inline-flex items-center gap-2 text-sm text-white/70">
              <Truck className="w-4 h-4" />
              Delivery fee communicated after your order
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
