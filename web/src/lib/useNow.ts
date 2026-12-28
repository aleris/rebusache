import { useEffect, useState } from 'react';
import { getEffectiveNow } from './devParams';

/** Re-renders periodically so local 02:00 release gates update without a refresh. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => getEffectiveNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(getEffectiveNow()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
