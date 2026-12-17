'use client';

import { useEffect, useState } from 'react';

export function useIsWideViewport(minWidth = 1280): boolean {
  const [isWide, setIsWide] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia(`(min-width: ${minWidth}px)`);
    const update = () => setIsWide(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [minWidth]);

  return isWide;
}
