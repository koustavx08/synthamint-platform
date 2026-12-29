import { useEffect, useRef, useState } from 'react';
import { useSignMessage } from 'wagmi';
import {
  RustSessions, SessionError, type Snapshot, type Action, type Connection, type Strategy,
} from '../services/rustSessions';
import type { CollabSession } from '../services/collabSocket';

type Blend = Extract<Action, {type: 'blending'}>;
const invite = () => new URLSearchParams(location.hash.slice(1)).get('collab') || '';
const link = (id: string) => location.origin + '/collab-create#collab=' + id;
const message = (error: unknown) => error instanceof SessionError
  ? error.message : 'Could not access this session. Check browser storage and reconnect.';

export function useRustSession(wallet?: `0x${string}`) {
  const { signMessageAsync } = useSignMessage();
  const client = useRef<RustSessions>();
  const [frame, setFrame] = useState<Snapshot>();
  const [status, setStatus] = useState<Connection>('closed');
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingRevision, setPendingRevision] = useState(-1);
  const [draft, setDraft] = useState<string>();
  const [blend, setBlend] = useState<Blend>();
  const current = frame?.session;
  const online = status === 'online';
  const busy = saving || (current?.revision ?? -1) < pendingRevision;

  useEffect(() => {
    if (!wallet) return;
    const connection = new RustSessions(wallet, setFrame, (state, reason) => {
      setStatus(state);
      if (reason) {
        setError(reason.message);
        setFrame(undefined);
        setPendingRevision(-1);
        setDraft(undefined);
        setBlend(undefined);
      }
    });
    client.current = connection;
    connection.resume(invite());
    return () => {
      client.current = undefined;
      connection.dispose();
    };
  }, [wallet]);

  async function enter(id?: string) {
    const connection = client.current;
    if (!connection || !wallet || joining) return;
    setError('');
    setJoining(true);
    try {
      const joined = await connection.enter(text => signMessageAsync({ account: wallet, message: text }), id);
      if (joined && connection === client.current) history.replaceState(null, '', link(joined));
    } catch (e) {
      setError(message(e));
    } finally {
      setJoining(false);
    }
  }

  // Coalesce text/slider changes. Only rebase edits while prompts are editable.
  // Votes and generation are never replayed against a different revision.
  const editing = current?.status === 'prompting' || current?.status === 'waiting';
  useEffect(() => {
    if (!editing) {
      setDraft(undefined);
      setBlend(undefined);
      return;
    }
    if (!current || !frame || !online || busy || error) return;
    const action: Action | undefined = draft !== undefined ? {type:'prompt',prompt:draft} : blend;
    if (!action) return;
    const connection = client.current;
    if (!connection) return;
    const timer = setTimeout(async () => {
      setSaving(true);
      try {
        const saved = await connection.send(current.revision, action);
        setPendingRevision(saved.revision);
        if (action.type === 'prompt') setDraft(value => value === draft ? undefined : value);
        else setBlend(value => value === blend ? undefined : value);
        setFrame(previous => previous && previous.session.revision < saved.revision
          ? {...previous, session: saved} : previous);
      } catch (e) {
        if (e instanceof SessionError && e.code === 'conflict') {
          setPendingRevision(current.revision + 1);
        } else {
          setError(message(e));
        }
      } finally {
        setSaving(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [current, frame, online, editing, busy, draft, blend, error]);

  async function submit(action: Action) {
    if (!client.current || !current || busy || !online) return;
    setSaving(true);
    setError('');
    try {
      const saved = await client.current.send(current.revision, action);
      setPendingRevision(saved.revision);
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  }

  const session: CollabSession | null = current && frame ? {
    ...current,
    id: current.id,
    host: current.host,
    status: current.status,
    guest: current.guest ?? undefined,
    generatedImage: frame.generatedImage ?? undefined,
    mintTransactionHash: current.mintTransactionHash ?? undefined,
  } : null;
  return {
    enter, submit, session, error, status, client: client.current,
    mode: frame?.role ?? 'menu',
    joining: joining || (!frame && status !== 'closed'),
    invite: invite(),
    link: current ? link(current.id) : '',
    busy: !online || busy || draft !== undefined || !!blend,
    preview: frame?.preview ?? false,
    ai: frame?.ai ?? false,
    prompt: draft ?? (frame?.role === 'host' ? current?.hostPrompt : current?.guestPrompt) ?? '',
    strategy: blend?.strategy ?? current?.blendingStrategy ?? 'fusion',
    weight: [Math.round((blend?.weights[0] ?? current?.promptWeights[0] ?? 0.5) * 100)],
    editPrompt(value: string) {
      setError('');
      setDraft(value);
    },
    editBlend(strategy: Strategy, weights: number[]) {
      setError('');
      setBlend({type:'blending', strategy, weights:[weights[0], weights[1]]});
    },
  };
}
