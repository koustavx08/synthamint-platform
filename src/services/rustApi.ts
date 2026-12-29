// Same-origin reverse proxy. Each path is independently reversible.
export const rustBlend = import.meta.env.VITE_RUST_BLEND === 'true';
export const rustAI = import.meta.env.VITE_RUST_AI === 'true';
export const rustStorage = import.meta.env.VITE_RUST_STORAGE === 'true';

export class GenerationError extends Error {}

export async function generate<T>(body: unknown): Promise<T> {
  const key = crypto.randomUUID();
  const response = await fetch('/api/v1/ai', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(105000),
    headers: {'content-type':'application/json','x-result-key':key},
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const messages: Record<number, string> = {
      429: 'Generation limit reached. Try again later. Daily quotas may need to reset.',
      422: 'Check the prompts and generation settings. For FLUX, use up to 2,048 characters per image.',
      502: 'The AI provider could not complete this request. Try again later.',
    };
    throw new GenerationError(messages[response.status] ?? 'The generation service is unavailable.');
  }
  const {id, result} = await response.json();
  if (id) sessionStorage.setItem('synthamint:result:' + id, key);
  return result;
}

export async function postV1<T>(path: string, body: unknown, timeout = 10000): Promise<T> {
  const response = await fetch('/api/v1/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`SynthaMint request failed (${response.status})`);
  return response.json();
}
