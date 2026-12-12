import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Backs a single "which item's drawer is open" piece of state with a URL
 * query param instead of local useState. Opening or closing it then becomes
 * a real history entry, so the browser/device Back button steps back
 * through what was actually open on this screen -- closing the drawer (or
 * reopening it) -- instead of leaving the screen entirely.
 */
export function useDetailParam(key: string): [string | null, (value: string | null) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = searchParams.get(key);
  const setValue = useCallback(
    (next: string | null) => {
      setSearchParams((prev) => {
        const params = new URLSearchParams(prev);
        if (next === null) params.delete(key);
        else params.set(key, next);
        return params;
      });
    },
    [key, setSearchParams]
  );
  return [value, setValue];
}
