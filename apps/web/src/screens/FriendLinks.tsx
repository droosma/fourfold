import { MAX_LINK_NAME } from '@fourfold/protocol';
import type { FriendLinkItem } from '@fourfold/protocol';
import { useEffect, useState } from 'react';
import {
  extendFriendLink,
  friendLinkUrl,
  makeFriendLink,
  renameFriendLink,
  savedLinkCodes,
  saveLinkCode,
  stopFriendLink,
  stopFriendLinks,
} from '../data/friendLink';
import type { LinkChangeResult } from '../data/friendLink';
import { formatTimeLeft } from '../data/relaxed';
import { canShare, shareLink } from '../data/shareLink';
import type { ShareOutcome } from '../data/shareLink';
import { useFriendLinks } from '../data/useFriendLinks';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import styles from './FriendLinks.module.css';

const SHARE_TEXT = 'Be my friend on Fourfold';

const SHARED: Record<ShareOutcome, string> = {
  shared: 'Link shared. Who opens it can become your friend.',
  copied: 'Link copied. Send it to your friend.',
  closed: 'The link was not shared.',
  failed: 'Could not copy. Select the link and copy it.',
};

const dayAndMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });

const titleOf = ({ name, madeAt }: FriendLinkItem) =>
  name ?? `Link of ${dayAndMonth.format(madeAt)}`;

const joinedText = (joins: number) => `${joins} ${joins === 1 ? 'friend' : 'friends'} joined`;

type RowProps = {
  item: FriendLinkItem;
  now: number;
  busy: boolean;
  onShare: (() => void) | null;
  onRename(name: string): Promise<boolean>;
  onExtend(): void;
  onStop(): void;
};

function LinkRow({ item, now, busy, onShare, onRename, onExtend, onStop }: RowProps) {
  const [open, setOpen] = useState<'menu' | 'rename' | 'stop' | null>(null);
  const [name, setName] = useState('');
  const title = titleOf(item);

  useEffect(() => {
    if (open !== 'menu') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const action = (label: string, act: () => void) => (
    <button type="button" className={buttons.button} disabled={busy} onClick={act}>
      {label}
    </button>
  );

  return (
    <li className={styles.item}>
      <strong>{title}</strong>
      <button
        type="button"
        className={buttons.button}
        aria-label={`Actions for ${title}`}
        aria-expanded={open === 'menu'}
        onClick={() => setOpen(open === 'menu' ? null : 'menu')}
      >
        ⋯
      </button>
      <small>
        {formatTimeLeft(item.endsAt, now)} left · {joinedText(item.joins)}
      </small>
      {!onShare && <small>Made on another device, so you cannot share it here.</small>}
      {open === 'menu' && (
        <div className={styles.actions} role="group" aria-label={title}>
          {onShare &&
            action(canShare() ? 'Share' : 'Copy', () => {
              setOpen(null);
              onShare();
            })}
          {action('Rename', () => {
            setName(item.name ?? '');
            setOpen('rename');
          })}
          {action('7 more days', () => {
            setOpen(null);
            onExtend();
          })}
          {action('Stop', () => setOpen('stop'))}
        </div>
      )}
      {open === 'rename' && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void onRename(name.trim()).then((done) => {
              if (done) setOpen(null);
            });
          }}
        >
          <label>
            Name, only for you
            <input
              value={name}
              maxLength={MAX_LINK_NAME}
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className={styles.actions}>
            <button type="submit" className={buttons.go} disabled={busy}>
              Save
            </button>
            {action('Cancel', () => setOpen(null))}
          </div>
        </form>
      )}
      {open === 'stop' && (
        <>
          <p className={styles.question}>Stop this link? Your friends stay your friends.</p>
          <div className={styles.actions}>
            {action('Stop link', onStop)}
            <button type="button" className={buttons.go} autoFocus onClick={() => setOpen(null)}>
              Keep
            </button>
          </div>
        </>
      )}
    </li>
  );
}

type Props = { playerId: string; onSignedOut(): void };

export function FriendLinks({ playerId, onSignedOut }: Props) {
  const { links, failure, now, reload } = useFriendLinks(playerId);
  const codes = savedLinkCodes(playerId);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const link = shown === null ? null : friendLinkUrl(shown);
  const [asking, setAsking] = useState(false);
  const mounted = useMounted();

  function start() {
    setBusy(true);
    setMessage(null);
    setShown(null);
  }

  async function share(code: string) {
    const url = friendLinkUrl(code);
    const outcome = await shareLink(url, SHARE_TEXT);
    if (!mounted.current) return;
    setBusy(false);
    setMessage(SHARED[outcome]);
    if (outcome === 'failed') setShown(code);
  }

  async function invite() {
    start();
    const result = await makeFriendLink();
    if (result.ok) saveLinkCode(playerId, result.link.id, result.link.code);
    if (!mounted.current) return;
    if (result.ok) {
      reload();
      return share(result.link.code);
    }
    setBusy(false);
    if (result.reason === 'signed-out') return onSignedOut();
    if (result.reason === 'failed') return setMessage('Could not make the link. Try again.');
    reload();
    setMessage('You have 5 links that work. Stop one first.');
  }

  async function change(send: () => Promise<LinkChangeResult>, failed: string) {
    start();
    const result = await send();
    if (!mounted.current) return false;
    setBusy(false);
    if (result === 'signed-out') onSignedOut();
    else if (result === 'failed') setMessage(failed);
    else {
      if (result === 'gone') setMessage('That link is over.');
      reload();
    }
    return result === 'done';
  }

  async function stopAll() {
    setAsking(false);
    const done = await change(stopFriendLinks, 'Could not stop your links. Try again.');
    if (done) setMessage('All your links are stopped.');
  }

  return (
    <div className={styles.links}>
      <button type="button" className={buttons.go} disabled={busy} onClick={() => void invite()}>
        Add a friend
      </button>
      <p role="status">{message}</p>
      {shown && (
        <>
          <p className={styles.url}>{link}</p>
          <button
            type="button"
            className={buttons.go}
            disabled={busy}
            onClick={() => {
              start();
              void share(shown);
            }}
          >
            {canShare() ? 'Share' : 'Copy'}
          </button>
        </>
      )}
      {failure && (
        <>
          <p role="alert">Your links did not load.</p>
          <button
            type="button"
            className={buttons.go}
            onClick={failure === 'signed-out' ? onSignedOut : reload}
          >
            Try again
          </button>
        </>
      )}
      {links.length > 0 && (
        <section className={styles.links} aria-labelledby="links-title">
          <h2 id="links-title">Your links</h2>
          <ul>
            {links.map((item) => {
              const code = codes[item.id];
              return (
                <LinkRow
                  key={item.id}
                  item={item}
                  now={now}
                  busy={busy}
                  onShare={
                    code === undefined
                      ? null
                      : () => {
                          start();
                          void share(code);
                        }
                  }
                  onRename={(name) =>
                    change(
                      () => renameFriendLink(item.id, name),
                      'Could not rename the link. Try again.',
                    )
                  }
                  onExtend={() =>
                    void change(
                      () => extendFriendLink(item.id),
                      'Could not extend the link. Try again.',
                    )
                  }
                  onStop={() =>
                    void change(
                      () => stopFriendLink(item.id),
                      'Could not stop the link. Try again.',
                    )
                  }
                />
              );
            })}
          </ul>
          {links.length > 1 && !asking && (
            <button
              type="button"
              className={buttons.button}
              disabled={busy}
              onClick={() => setAsking(true)}
            >
              Stop all links
            </button>
          )}
          {links.length > 1 && asking && (
            <>
              <p>Stop all links? Your friends stay your friends.</p>
              <button
                type="button"
                className={buttons.button}
                disabled={busy}
                onClick={() => void stopAll()}
              >
                Stop links
              </button>
              <button
                type="button"
                className={buttons.go}
                autoFocus
                onClick={() => setAsking(false)}
              >
                Keep
              </button>
            </>
          )}
        </section>
      )}
    </div>
  );
}
