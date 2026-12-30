import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Search, ArrowUpRight } from 'lucide-react';
import { useStoryMint } from '@/hooks/useStoryMint';

export default function ComicGallery() {
  const { comics, isLoading, error } = useStoryMint();
  const [search, setSearch] = useState('');
  const [count, setCount] = useState(12);
  const matches = comics.filter((comic) =>
    [comic.name, comic.description, comic.story].some((text) =>
      text.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  const more = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = more.current;
    if (!button || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setCount((c) => c + 12);
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, [matches.length, count]);

  return (
    <main id="content" className="studio wrap" data-title="gallery">
      <h1>Gallery</h1>
      <p>Artwork and comics minted on Avalanche Fuji.</p>
      <div className="gallery-tools">
        <label>
          <Search size={19} />
          <input
            type="search"
            aria-label="Search the gallery"
            value={search}
            placeholder="Search titles and stories"
            onChange={(e) => {
              setSearch(e.target.value);
              setCount(12);
            }}
          />
        </label>
        <Link className="action" to="/storymint">
          Start a comic <ArrowUpRight />
        </Link>
      </div>
      {isLoading ? (
        <p className="pending" role="status">Loading the gallery…</p>
      ) : error ? (
        <div className="notice">
          <p role="alert">{error}</p>
          <button className="text-action" onClick={() => location.reload()}>
            Try again
          </button>
        </div>
      ) : !matches.length ? (
        <div className="notice" role="status">
          <h2>{search ? 'No matches' : 'Nothing to show yet'}</h2>
          {search && (
            <button className="text-action" onClick={() => setSearch('')}>
              Clear search
            </button>
          )}
        </div>
      ) : (
        <section className="library" aria-label="Minted NFTs">
          {matches.slice(0, count).map((comic, i) => (
            <article key={comic.tokenId} style={{ '--i': i % 12 } as React.CSSProperties}>
              <img src={comic.image} loading="lazy" referrerPolicy="no-referrer" alt={comic.name} />
              <small>Token #{comic.tokenId}</small>
              <h2>{comic.name}</h2>
              <p>{comic.description}</p>
              {comic.story && (
                <details>
                  <summary>Read story</summary>
                  <p>{comic.story}</p>
                </details>
              )}
            </article>
          ))}
        </section>
      )}
      {count < matches.length && (
        <button ref={more} className="action secondary" onClick={() => setCount(count + 12)}>
          Show more
        </button>
      )}
    </main>
  );
}
