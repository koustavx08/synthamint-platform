import { GenerationError } from '@/services/rustApi';
import { useState } from 'react';
import { useAccount } from 'wagmi';
import { ArrowRight, Download, Plus, X } from 'lucide-react';
import { useMintPriceLabel } from '@/services/fuji';
import IPFSConfigModal from './IPFSConfigModal';
import { aiImageService } from '@/services/aiImageService';
import { aiStoryService, type StoryGenerationResult } from '@/services/aiStoryService';
import { createComicLayout } from '@/services/comicLayoutService';
import { usePinataConfig } from '@/hooks/usePinataConfig';
import { useNFTMinting } from '@/hooks/useNFTMinting';
import NFTMetadataForm from './NFTMetadataForm';

const MIN_PROMPTS = 3;
const MAX_PROMPTS = 6;

const serverAI = import.meta.env.VITE_RUST_AI === 'true';
type AIModel = 'auto' | 'custom';

const StoryMint = () => {
  const [prompts, setPrompts] = useState<string[]>(['', '', '']);
  const { isConnected } = useAccount();
  const price = useMintPriceLabel();
  const [config, setConfig] = useState(false);
  const [story, setStory] = useState('');
  const [storyMetadata, setStoryMetadata] = useState<StoryGenerationResult['metadata']>();
  const [comicUrl, setComicUrl] = useState('');
  const [nftName, setNftName] = useState('');
  const [nftDescription, setNftDescription] = useState('');
  const [step, setStep] = useState<'input' | 'generating' | 'preview'>('input');
  const [error, setError] = useState<string | null>(null);
  const [aiModel, setAiModel] = useState<AIModel>('auto');
  const [customModelId, setCustomModelId] = useState('');
  const [useComicStyle, setUseComicStyle] = useState(true);
  const [characterDialogue, setCharacterDialogue] = useState(false);
  const [maxLength, setMaxLength] = useState(800);
  const [temperature, setTemperature] = useState(0.8);
  const availableModels = aiStoryService.getAvailableModels();

  const { pinataApiKey, pinataSecretKey, hasCredentials, saveConfig } = usePinataConfig();
  const { mintNFT, isLoading, isUploading, isSuccess, hash } = useNFTMinting({
    imageUrl: comicUrl,
    prompt: prompts.join(' | '),
    pinataApiKey,
    pinataSecretKey,
    nftName,
    nftDescription,
    onConfigRequired: () => setConfig(true),
    extraMetadata: {
      story,
      type: 'ComicNFT',
      aiModel: storyMetadata?.model,
      modelId: storyMetadata?.modelId,
      generatedAt: storyMetadata?.generatedAt,
      style: storyMetadata?.style,
      useComicStyle,
      characterDialogue,
      maxLength,
      temperature,
      processingTime: storyMetadata?.processingTime,
    },
  });

  const handlePromptChange = (idx: number, value: string) => {
    setPrompts((prev) => prev.map((p, i) => (i === idx ? value : p)));
  };

  const addPrompt = () => {
    if (prompts.length < MAX_PROMPTS) setPrompts([...prompts, '']);
  };
  const removePrompt = (idx: number) => {
    if (prompts.length > MIN_PROMPTS) setPrompts(prompts.filter((_, i) => i !== idx));
  };

  const handleGenerate = async () => {
    setError(null);
    setStep('generating');
    try {
      // 1. Generate images for each prompt
      const imageResults = await Promise.all(
        prompts.map((prompt) => aiImageService.generateImage({ prompt })),
      );
      const urls = imageResults.map((r) => r.url);

      // 2. Generate story with enhanced options
      const storyResult = await aiStoryService.generateStory({
        prompts,
        model: aiModel,
        customModelId: aiModel === 'custom' ? customModelId : undefined,
        useComicStyle,
        characterDialogue,
        maxLength,
        temperature,
      });
      setStory(storyResult.story);
      setStoryMetadata(storyResult.metadata);

      // 3. Compose comic
      const layout = await createComicLayout({
        imageUrls: urls,
        layout: 'horizontal',
        width: 512,
        height: 512,
      });
      setComicUrl(layout.comicUrl);
      setStep('preview');
    } catch (err) {
      setError(
        err instanceof GenerationError ? err.message : 'Could not finish the comic. Your panels are still here. Check the service and try again.',
      );
      setStep('input');
    }
  };

  return (
    <main className="studio wrap" id="content">
      <h1>Story Mint Studio</h1>
      <p>Write one scene per panel. We’ll illustrate the sequence and weave it into a story.</p>
      {step === 'input' && (
        <form
          className="workbench"
          onSubmit={(e) => {
            e.preventDefault();
            void handleGenerate();
          }}
        >
          <section className="panels">
            <h2>Your panels</h2>
            {prompts.map((prompt, i) => (
              <div key={i}>
                <div className="between">
                  <label htmlFor={'panel-' + i}>Panel {i + 1}</label>
                  {prompts.length > MIN_PROMPTS && (
                    <button
                      className="text-action"
                      type="button"
                      aria-label={'Remove panel ' + (i + 1)}
                      onClick={() => removePrompt(i)}
                    >
                      <X size={18} /> Remove
                    </button>
                  )}
                </div>
                <textarea
                  id={'panel-' + i}
                  placeholder={
                    'Panel ' +
                    (i + 1) +
                    ': ' +
                    (['Set the scene…', 'What changes?', 'What happens next?'][i] ||
                      'Describe the next scene…')
                  }
                  rows={2}
                  required
                  maxLength={4000}
                  value={prompt}
                  onChange={(e) => handlePromptChange(i, e.target.value)}
                />
              </div>
            ))}
            {prompts.length < MAX_PROMPTS && (
              <button type="button" className="text-action" onClick={addPrompt}>
                <Plus size={18} /> Add panel ({prompts.length}/{MAX_PROMPTS})
              </button>
            )}
          </section>
          <section className="story-options">
            <h2>Story settings</h2>
            <label>
              <input
                type="checkbox"
                checked={useComicStyle}
                onChange={(e) => setUseComicStyle(e.target.checked)}
              />{' '}
              Comic style
            </label>
            <label>
              <input
                type="checkbox"
                checked={characterDialogue}
                onChange={(e) => setCharacterDialogue(e.target.checked)}
              />{' '}
              Character dialogue
            </label>
            <label>
              Story length · {maxLength} tokens
              <small>Higher limits allow a longer story.</small>
              <input
                type="range"
                min="200"
                max="1500"
                step="50"
                value={maxLength}
                onChange={(e) => setMaxLength(+e.target.value)}
              />
            </label>
            <label>
              Variation · {temperature}
              <small>Higher temperature makes the wording more surprising.</small>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.1"
                value={temperature}
                onChange={(e) => setTemperature(+e.target.value)}
              />
            </label>
            {!serverAI && (
              <>
                <label>
                  Story model
                  <select value={aiModel} onChange={(e) => setAiModel(e.target.value as AIModel)}>
                    <option value="auto">Automatic</option>
                    <option value="custom">Custom Hugging Face model</option>
                  </select>
                </label>
                {aiModel === 'custom' && (
                  <label>
                    Model ID
                    <input
                      list="models"
                      value={customModelId}
                      required
                      onChange={(e) => setCustomModelId(e.target.value)}
                      placeholder="author/model"
                    />
                    <datalist id="models">
                      {[...new Set([...availableModels.story, ...availableModels.comic])].map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </label>
                )}
                {!aiStoryService.isConfigured() && (
                  <p>Live story generation is unavailable. A sample story may be used.</p>
                )}
              </>
            )}
            <button
              className="action"
              disabled={
                prompts.some((p) => !p.trim()) || (aiModel === 'custom' && !customModelId.trim())
              }
            >
              Generate comic story <ArrowRight />
            </button>
            {error && <p role="alert">{error}</p>}
          </section>
        </form>
      )}
      {step === 'generating' && (
        <p className="notice" role="status">
          Illustrating {prompts.length} panels and writing your story…
        </p>
      )}
      {step === 'preview' && (
        <section className="result">
          <img src={comicUrl} alt="Comic Preview" />
          <div className="actions">
            <a href={comicUrl} download="synthamint-comic.png" className="text-action">
              <Download size={18} /> Save comic
            </a>
            {!isLoading && !hash && (
              <button className="text-action" onClick={() => setStep('input')}>
                Edit panels
              </button>
            )}
          </div>
          <div className="workbench">
            <article>
              <h2>Generated story</h2>
              <p>{story}</p>
              <small>
                {[
                  storyMetadata?.modelId || storyMetadata?.model,
                  storyMetadata?.style,
                  storyMetadata?.generatedAt && new Date(storyMetadata.generatedAt).toLocaleString(),
                  storyMetadata?.tokenCount && storyMetadata.tokenCount + ' tokens',
                  storyMetadata?.processingTime && Math.round(storyMetadata.processingTime) + ' ms',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </article>
            <section>
              <h2>{isSuccess ? 'Comic NFT minted' : 'Mint on Fuji'}</h2>
              {!isConnected ? (
                <p>Connect a wallet above if you’d like to mint this comic.</p>
              ) : (
                !isSuccess && (
                  <>
                    <p>
                      This publishes the comic, story and prompts to IPFS before the wallet opens.
                      Cancelling in your wallet leaves them public.
                    </p>
                    <NFTMetadataForm
                      nftName={nftName}
                      nftDescription={nftDescription}
                      onNameChange={setNftName}
                      onDescriptionChange={setNftDescription}
                    />
                    {!hasCredentials ? (
                      <button className="action" onClick={() => setConfig(true)}>
                        Configure IPFS
                      </button>
                    ) : (
                      <button className="action" onClick={mintNFT} disabled={isLoading}>
                        {isUploading
                          ? 'Preparing comic…'
                          : isLoading
                            ? 'Confirming…'
                            : 'Publish and mint · ' + price}
                      </button>
                    )}
                  </>
                )
              )}
              {hash && (
                <a
                  className="text-action"
                  target="_blank"
                  rel="noreferrer"
                  href={'https://testnet.snowtrace.io/tx/' + hash}
                >
                  View transaction
                </a>
              )}
            </section>
          </div>
        </section>
      )}
      {config && (
        <IPFSConfigModal isOpen={config} onClose={() => setConfig(false)} onSave={saveConfig} />
      )}
    </main>
  );
};
export default StoryMint;
