import { useEffect, useRef, useState } from 'react';
import { Heart } from '@phosphor-icons/react';

/** Çalan şarkı satırındaki üç çubuk; duraklatılınca durur. */
export function PlayingBars({ isPlaying, className = '' }: { isPlaying: boolean; className?: string }) {
  return (
    <span className={`asio-eq ${className}`} data-playing={isPlaying} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

/**
 * Beğeni kalbi. Yalnızca aynı şarkı o an beğenildiğinde zıplar;
 * liste açılırken veya şarkı değişirken animasyon oynamaz.
 */
export function LikeHeart({
  trackId,
  isFavorite,
  size
}: {
  trackId: string;
  isFavorite: boolean;
  size: number;
}) {
  const previous = useRef({ trackId, isFavorite });
  const [pop, setPop] = useState(false);

  useEffect(() => {
    const before = previous.current;
    previous.current = { trackId, isFavorite };
    if (before.trackId !== trackId || !isFavorite) setPop(false);
    else if (!before.isFavorite) setPop(true);
  }, [trackId, isFavorite]);

  return (
    <span className={`inline-flex ${pop ? 'asio-heart-pop' : ''}`} onAnimationEnd={() => setPop(false)}>
      <Heart size={size} weight={isFavorite ? 'fill' : 'regular'} />
    </span>
  );
}
