import { z } from 'zod';
import { getAddress } from 'viem';

export const useRustTransport = import.meta.env.VITE_RUST_COLLAB === 'true';
const base = '/api/v1/collaboration';
const uuid = z.string().uuid();
const role = z.enum(['host', 'guest']);
const strategy = z.enum(['merge', 'weighted', 'fusion', 'style-transfer']);
const sessionSchema = z.object({
  id: uuid, revision: z.number().int().nonnegative(),
  host: z.string(), guest: z.string().nullable(),
  hostPrompt: z.string(), guestPrompt: z.string(),
  hostApproved: z.boolean(), guestApproved: z.boolean(),
  blendingStrategy: strategy, promptWeights: z.array(z.number().min(0).max(1)).length(2),
  imageId: uuid.nullable(), mintTransactionHash: z.string().nullable(),
  status: z.enum(['waiting', 'prompting', 'generating', 'approving', 'minting', 'completed']),
});
const snapshot = z.object({
  type: z.literal('snapshot'), role, session: sessionSchema,
  preview: z.boolean(), ai: z.boolean().default(false),
  generatedImage: z.string().regex(/^data:image\/(svg\+xml|png);base64,/).nullable(),
});
const challenge = z.object({ id: uuid, message: z.string() });
const grant = z.object({ token: uuid, role, session: sessionSchema });
export type Snapshot = z.infer<typeof snapshot>;
export type Strategy = z.infer<typeof strategy>;
export type Action =
  | { type: 'prompt'; prompt: string }
  | { type: 'blending'; strategy: Strategy; weights: [number, number] }
  | { type: 'generate' }
  | { type: 'approval'; approved: boolean };

const errors = {
  expired: 'Session expired or authorization failed. Start or join a session again.',
  conflict: 'The session changed. Check the latest version and try again.',
  invalid: 'Check your invitation, prompts and blend settings.',
  offline: 'Session service unavailable. Check your connection and try again.',
  protocol: 'Unexpected response from the session service.',
  signature: 'Wallet signature was not completed.',
};
export class SessionError extends Error {
  constructor(public code: keyof typeof errors) { super(errors[code]); }
}

async function post<T extends z.ZodTypeAny>(
  path: string, body: unknown, schema: T, token?: string, timeout = 10000,
): Promise<z.infer<T>> {
  let response: Response;
  try {
    response = await fetch(base + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new SessionError('offline');
  }
  if (!response.ok) {
    if (response.status === 409) throw new SessionError('conflict');
    if (response.status === 401) throw new SessionError('expired');
    if ([400, 413, 422].includes(response.status)) throw new SessionError('invalid');
    throw new SessionError('offline');
  }
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new SessionError('protocol');
  return parsed.data;
}

export type Connection = 'connecting' | 'online' | 'retrying' | 'closed';

export class RustSessions {
  private socket?: WebSocket;
  private timer?: ReturnType<typeof setTimeout>;
  private watchdog?: ReturnType<typeof setTimeout>;
  private attempts = 0;
  private active?: { id: string; token: string };
  private disposed = false;
  private lastRevision = -1;

  constructor(
    private wallet: string,
    private onSnapshot: (value: Snapshot) => void,
    private onStatus: (status: Connection, error?: SessionError) => void,
  ) {}

  private key(id: string) {
    return 'synthamint:collab:' + this.wallet.toLowerCase() + ':' + id;
  }

  async enter(sign: (message: string) => Promise<string>, joinId?: string) {
    if (joinId && !uuid.safeParse(joinId).success) throw new SessionError('invalid');
    const {id, message} = await post('/challenges', {wallet: this.wallet, joinId}, challenge);
    // Do not ask a wallet to sign arbitrary server-provided content.
    const action = joinId ? 'Join session ' + joinId : 'Create a session';
    const expected = [
      'SynthaMint collaboration at ' + location.host, action,
      'Wallet: ' + getAddress(this.wallet), 'Nonce: ' + id,
      'Valid for five minutes. This signature does not authorize a transaction.',
    ].join('\n');
    if (message !== expected || this.disposed) throw new SessionError('protocol');
    const signature = await sign(message).catch(() => { throw new SessionError('signature'); });
    if (this.disposed) return;
    const data = await post('/sessions', {challengeId: id, signature}, grant);
    if (this.disposed) return;
    if (data.role !== (joinId ? 'guest' : 'host') || (joinId && data.session.id !== joinId)) {
      throw new SessionError('protocol');
    }
    sessionStorage.setItem(this.key(data.session.id), data.token);
    this.connect(data.session.id, data.token);
    return data.session.id;
  }

  resume(id: string) {
    if (!uuid.safeParse(id).success) return false;
    const token = sessionStorage.getItem(this.key(id));
    if (!token) return false;
    this.connect(id, token);
    return true;
  }

  async pin(name: string, description: string) {
    if (!this.active) throw new SessionError('expired');
    return post('/sessions/' + this.active.id + '/pin', { name, description },
      z.object({ uri: z.string().regex(/^ipfs:\/\/[a-zA-Z0-9]{46,128}$/) }), this.active.token, 90000);
  }

  async confirm(hash: string) {
    if (!this.active) throw new SessionError('expired');
    return post('/sessions/' + this.active.id + '/confirm', { hash }, sessionSchema, this.active.token, 60000);
  }

  private connect(id: string, token: string) {
    this.active = { id, token };
    this.lastRevision = -1;
    this.attempts = 0;
    this.open();
  }

  private open() {
    const active = this.active;
    if (this.disposed || !active) return;
    this.onStatus(this.attempts ? 'retrying' : 'connecting');
    const url = new URL(base + '/sessions/' + active.id + '/stream', location.origin);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url.href);
    this.socket = ws;
    const arm = () => {
      clearTimeout(this.watchdog);
      this.watchdog = setTimeout(() => ws.close(), 25000);
    };
    arm();
    ws.onopen = () => ws.send(JSON.stringify({token: active.token}));
    ws.onmessage = event => {
      if (ws !== this.socket) return;
      arm();
      try {
        const value = JSON.parse(event.data);
        if (value.error === 'unauthorized') return this.fail('expired');
        if (value.type === 'heartbeat') return;
        const frame = snapshot.parse(value);
        if (frame.session.id !== active.id ||
            frame.session[frame.role]?.toLowerCase() !== this.wallet.toLowerCase()) {
          return this.fail('protocol');
        }
        this.attempts = 0;
        this.onStatus('online');
        if (frame.session.revision >= this.lastRevision) {
          this.lastRevision = frame.session.revision;
          this.onSnapshot(frame);
        }
      } catch {
        this.fail('protocol');
      }
    };
    ws.onclose = () => {
      if (ws !== this.socket) return;
      clearTimeout(this.watchdog);
      this.onStatus('retrying');
      const delay = Math.min(10000, 500 * 2 ** this.attempts++);
      this.timer = setTimeout(() => this.open(), delay);
    };
  }

  async send(revision: number, action: Action) {
    const active = this.active;
    if (!active || this.socket?.readyState !== WebSocket.OPEN) throw new SessionError('offline');
    try {
      return await post('/sessions/' + active.id + '/actions', {revision, action}, sessionSchema, active.token);
    } catch (error) {
      if (error instanceof SessionError && error.code === 'expired' && !this.disposed) this.fail('expired');
      throw error;
    }
  }

  private fail(code: 'expired' | 'protocol') {
    if (this.active) sessionStorage.removeItem(this.key(this.active.id));
    this.disconnect();
    this.onStatus('closed', new SessionError(code));
  }

  private disconnect() {
    clearTimeout(this.timer);
    clearTimeout(this.watchdog);
    const ws = this.socket;
    this.socket = undefined;
    this.active = undefined;
    ws?.close();
  }

  dispose() {
    this.disposed = true;
    this.disconnect();
  }
}
