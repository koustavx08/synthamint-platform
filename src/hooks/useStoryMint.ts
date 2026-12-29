import { useEffect, useState } from 'react';
import { loadGallery, type Comic } from '@/services/gallery';

export function useStoryMint() {
  const [comics, setComics] = useState<Comic[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string|null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    loadGallery(signal)
      .then(data => { if (!signal.aborted) setComics(data); })
      .catch(() => { if (!signal.aborted) setError('Unable to load the Fuji gallery. Try again later.'); })
      .finally(() => { if (!signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, []);
  return { comics, isLoading, error };
}
