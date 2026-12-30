import { GenerationError } from '@/services/rustApi';
import sky from '@/assets/sky.webp';
import { useEffect, useRef, useState } from 'react';
import { useAccount } from 'wagmi';
import { ArrowRight } from 'lucide-react';
import { aiImageService } from '@/services/aiImageService';
import NFTMinter from './NFTMinter';

const example =
  'A humpback whale sails above the sunset clouds, outlined in golden light against a deep blue sky.';

export default function ImageGenerator({
  initialPrompt,
  drawNow = false,
}: {
  initialPrompt: string;
  drawNow?: boolean;
}) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [art, setArt] = useState<{ url: string; prompt: string }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLElement>(null);
  const { isConnected } = useAccount();
  const services = aiImageService.getAvailableServices();

  async function generate() {
    const validation = aiImageService.validatePrompt(prompt);
    if (!validation.isValid) return setError(validation.message || 'Check your prompt.');
    setError('');
    setBusy(true);
    // On small screens the canvas is below the form.
    requestAnimationFrame(() => canvas.current?.scrollIntoView({ block: 'nearest' }));
    try {
      const { url } = await aiImageService.generateImage({
        prompt,
        size: '1024x1024',
        quality: 'standard',
        style: 'vivid',
      });
      setArt({ url, prompt });
    } catch (err) {
      setError(err instanceof GenerationError ? err.message : 'The image could not be generated. Your prompt is saved here. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }

  // "Draw it" on the home screen starts here; the ref keeps it to one request.
  const started = useRef(false);
  useEffect(() => {
    if (!drawNow || started.current || !services.length) return;
    started.current = true;
    void generate();
  });

  return (
    <div className="workbench">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void generate();
        }}
      >
        <label htmlFor="art-prompt">What do you imagine?</label>
        <textarea
          id="art-prompt"
          placeholder="Describe the subject, setting and light…"
          maxLength={4000}
          rows={6}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={busy}
        />
        <div className="between">
          <button
            type="button"
            className="text-action"
            onClick={() => setPrompt(example)}
            disabled={busy}
          >
            Use sample prompt
          </button>
          <span>{prompt.length} / 4,000</span>
        </div>
        <button className="action" disabled={busy || !prompt.trim() || !services.length}>
          {busy ? 'Creating illustration…' : 'Generate art'} <ArrowRight />
        </button>
        {!services.length ? (
          <p role="status">
            Image generation is offline. You can draft a prompt here or browse the gallery.
          </p>
        ) : (
          <small>{services.join(' · ')}</small>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
      <section aria-label="Artwork preview" aria-busy={busy}>
        <figure className="preview" ref={canvas}>
          {busy ? (
            <div className="blank" />
          ) : (
            <img
              key={art?.url}
              src={art?.url || sky}
              alt={art?.prompt || 'Example of a whale flying at sunset'}
            />
          )}
          <figcaption>
            {busy ? 'Generating…' : art ? 'Your illustration' : 'Example illustration'}
          </figcaption>
        </figure>
        {art && (
          <>
            <p>{art.prompt}</p>
            {isConnected ? (
              <NFTMinter key={art.url} imageUrl={art.url} prompt={art.prompt} />
            ) : (
              <p>To mint this illustration on Fuji, connect your wallet above.</p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
