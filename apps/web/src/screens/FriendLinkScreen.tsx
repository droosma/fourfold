import type { FriendLinkView } from '@fourfold/protocol';
import { useEffect, useState } from 'react';
import {
  acceptFriendLink,
  dropOpenedCode,
  FRIEND_LINK_ROUTE,
  openedCode,
  openFriendLink,
} from '../data/friendLink';
import type { AcceptLinkResult } from '../data/friendLink';
import { limitText } from '../data/friends';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import { Notice } from './Notice';
import { ServerAway } from './ServerAway';

const OVER = 'This friend link is over. Ask your friend for a new one.';
const OWN = 'This is your own link. Send it to a friend.';
const LIMITED = 'Too many links that did not work. Try again in an hour.';

type Page =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ask'; name: string }
  | { kind: 'line'; text: string };

const line = (text: string): Page => ({ kind: 'line', text });
const alreadyFriends = (name: string) => line(`You and ${name} are already friends.`);
const signIn = () => window.location.replace(signInHash(FRIEND_LINK_ROUTE));

function pageOf(view: FriendLinkView): Page {
  switch (view.state) {
    case 'ask':
      return { kind: 'ask', name: view.name };
    case 'own':
      return line(OWN);
    case 'friends':
      return alreadyFriends(view.name);
    case 'full':
      return line(limitText({ error: 'too-many-friends', player: view.player }, view.name));
  }
}

function pageAfter(result: AcceptLinkResult & { ok: false }, name: string): Page {
  switch (result.reason) {
    case 'over':
      return line(OVER);
    case 'limited':
      return line(LIMITED);
    case 'own-link':
      return line(OWN);
    case 'already-friends':
      return alreadyFriends(name);
    case 'limit':
      return line(limitText(result, name));
    default:
      return { kind: 'ask', name };
  }
}

type Props = { onHome(): void };

function Opened({ code, onHome }: Props & { code: string }) {
  const [page, setPage] = useState<Page>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notAccepted, setNotAccepted] = useState(false);
  const mounted = useMounted();

  useEffect(() => {
    let current = true;
    void openFriendLink(code).then((result) => {
      if (!current) return;
      if (result.ok) setPage(pageOf(result.view));
      else if (result.reason === 'signed-out') signIn();
      else if (result.reason === 'over') setPage(line(OVER));
      else if (result.reason === 'limited') setPage(line(LIMITED));
      else setPage({ kind: 'failed' });
    });
    return () => {
      current = false;
    };
  }, [code, attempt]);

  async function accept(name: string) {
    setBusy(true);
    setNotAccepted(false);
    const result = await acceptFriendLink(code);
    if (result.ok) dropOpenedCode();
    if (!mounted.current) return;
    setBusy(false);
    if (result.ok) return window.location.replace('#/friends');
    if (result.reason === 'signed-out') return signIn();
    setNotAccepted(result.reason === 'failed');
    setPage(pageAfter(result, name));
  }

  function toFriends() {
    dropOpenedCode();
    window.location.replace('#/friends');
  }

  if (page.kind === 'ask') {
    return (
      <Notice
        title={`${page.name} wants to be friends`}
        homeLabel="No thanks"
        onHome={() => {
          dropOpenedCode();
          onHome();
        }}
      >
        <button
          type="button"
          className={buttons.go}
          disabled={busy}
          onClick={() => void accept(page.name)}
        >
          Accept
        </button>
        {notAccepted && <p role="alert">That did not work. Try again.</p>}
      </Notice>
    );
  }
  return (
    <Notice title="Friend link" onHome={onHome}>
      {page.kind === 'loading' && <p role="status">Opening the link…</p>}
      {page.kind === 'failed' && (
        <>
          <p role="alert">The link did not load.</p>
          <button
            type="button"
            className={buttons.go}
            onClick={() => {
              setPage({ kind: 'loading' });
              setAttempt((count) => count + 1);
            }}
          >
            Try again
          </button>
        </>
      )}
      {page.kind === 'line' && (
        <>
          <p role="status">{page.text}</p>
          <button type="button" className={buttons.go} onClick={toFriends}>
            Go to Friends
          </button>
        </>
      )}
    </Notice>
  );
}

export function FriendLinkScreen({ onHome }: Props) {
  const [code] = useState(openedCode);
  const { state, reload } = usePlayer();
  const mustSignIn =
    state.status === 'signed-out' || (state.status === 'signed-in' && !state.player.nameChosen);

  useEffect(() => {
    if (code === null) window.location.replace('#/friends');
    else if (mustSignIn) signIn();
  }, [code, mustSignIn]);

  if (code !== null && state.status === 'signed-in' && !mustSignIn) {
    return <Opened code={code} onHome={onHome} />;
  }
  return (
    <Notice title="Friend link" onHome={onHome}>
      {state.status === 'unreachable' ? (
        <ServerAway onRetry={reload} />
      ) : (
        <p role="status">Loading…</p>
      )}
    </Notice>
  );
}
