import sky from '@/assets/sky.webp';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Folder } from 'lucide-react';
import { useMintPriceLabel } from '@/services/fuji';
import { aiImageService } from '@/services/aiImageService';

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
  const [prompt, setPrompt] = useState('');
  const navigate = useNavigate();
  const offline = !aiImageService.getAvailableServices().length;
  return (
    <main id="content">
      <div className="desktop wrap">
        <section className="window compose">
          <div className="titlebar" aria-hidden="true">
            <span>new picture</span>
          </div>
          <form
            className="window-body"
            onSubmit={(e) => {
              e.preventDefault();
              navigate('/solo-create', { state: { prompt: prompt.trim(), draw: true } });
            }}
          >
            <h1>
              <span>Type it.</span> <span>Watch it draw.</span>
            </h1>
            <label htmlFor="home-prompt">Your picture, in a sentence</label>
            <textarea
              id="home-prompt"
              rows={3}
              required
              maxLength={4000}
              placeholder="A humpback whale sails above the sunset clouds"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <div className="actions">
              <button className="action">
                Draw it <ArrowRight />
              </button>
              <Link className="text-action" to="/storymint">
                Start a comic
              </Link>
            </div>
            {offline && (
              <p role="status">Drawing is offline right now. You can still write your sentence.</p>
            )}
          </form>
        </section>
        <section className="window showing">
          <div className="titlebar" aria-hidden="true">
            <span>whale.art</span>
          </div>
          <figure>
            <img
              src={sky}
              alt="A humpback whale glides through the clouds in front of a golden sun."
              fetchPriority="high"
            />
            <figcaption>Example illustration</figcaption>
          </figure>
        </section>
      </div>
      <section className="window folders wrap">
        <div className="titlebar" aria-hidden="true">
          <span>starters</span>
        </div>
        <div className="window-body">
          <h2>Borrow a prompt</h2>
          <p>Open one and make it yours.</p>
          <div className="folder-row">
            {ideas.map(([title, text]) => (
              <Link className="folder" key={title} to="/solo-create" state={{ prompt: text }}>
                <Folder aria-hidden="true" />
                <span>
                  <strong>{title}</strong>
                  {text}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>
      <footer className="wrap">
        <span>Minting is optional · Avalanche Fuji · {price}</span>
        <Link to="/collab-create">Create with a friend</Link>
      </footer>
    </main>
  );
}
