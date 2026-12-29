// Same-origin reverse proxy. Each path is independently reversible.
export const rustBlend = import.meta.env.VITE_RUST_BLEND === 'true';
export const rustAI = import.meta.env.VITE_RUST_AI === 'true';
export const rustStorage = import.meta.env.VITE_RUST_STORAGE === 'true';

export async function generate<T>(body: unknown): Promise<T> {
  const key = crypto.randomUUID();
  const response = await fetch('/api/v1/ai', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(105000),
    headers: {'content-type':'application/json','x-result-key':key},
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(response.status === 429
    ? 'Generation limit reached. Please wait and retry.'
    : 'Generation failed. Please check your input or try again later.');
  const {id, result} = await response.json();
  sessionStorage.setItem('synthamint:result:' + id, key);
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
