import sky from '@/assets/sky.webp';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ArrowRight } from 'lucide-react';
import { useMintPriceLabel } from '@/services/fuji';

const ideas = [
  [
    'Above the sea',
    'A humpback whale swims through cobalt skies above a glowing sea of peach clouds, hand-painted in gouache.',
  ],
  [
    'The last train',
    'A train of paper lanterns winds through a moonlit forest, seen from a tiny station high in the trees.',
  ],
  [
    'Midnight orchard',
    'A fox picks a glowing pear in a midnight orchard, illustrated in indigo and gold ink.',
  ],
];

export default function Index() {
  const price = useMintPriceLabel();
  const hero = useRef<HTMLElement>(null);
  // The drifting sky pauses once it is scrolled out of view.
  useEffect(() => {
    const section = hero.current;
    if (!section || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) =>
      section.classList.toggle('resting', !entry.isIntersecting),
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, []);
  return (
    <main id="content">
      <section className="panorama" ref={hero}>
        <img
          className="sky"
          src={sky}
          alt="A humpback whale glides through the clouds in front of a golden sun."
          fetchPriority="high"
        />
        <div className="opening">
          <h1>
            Give your
            <br />
            world <em>wings.</em>
          </h1>
          <p>Turn a thought into art or a comic. Mint it if you like.</p>
          <div className="actions">
            <Link className="action" to="/solo-create">
              Create art <ArrowUpRight />
            </Link>
            <Link className="action secondary" to="/storymint">
              Start a comic <ArrowUpRight />
            </Link>
          </div>
        </div>
      </section>
      <section className="ideas wrap">
        <h2>Borrow a prompt</h2>
        <p>Choose a starting point and make it yours.</p>
        {ideas.map(([title, prompt]) => (
          <Link key={title} to="/solo-create" state={{ prompt }}>
            <strong>{title}</strong>
            <span>{prompt}</span>
            <ArrowRight aria-label="Use prompt" />
          </Link>
        ))}
      </section>
      <footer className="wrap">
        <span>Minting on Avalanche Fuji · {price}</span>
        <Link to="/collab-create">
          Create with a friend <ArrowUpRight size={17} />
        </Link>
      </footer>
    </main>
  );
}
