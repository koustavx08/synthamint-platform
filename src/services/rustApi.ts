// Same-origin reverse proxy. Each path is independently reversible.
export const rustBlend = import.meta.env.VITE_RUST_BLEND === 'true';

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
