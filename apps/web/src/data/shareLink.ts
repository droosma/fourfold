export type ShareOutcome = 'shared' | 'copied' | 'closed' | 'failed';

export const SHARE_TEXT = 'Play a game of Fourfold with me';

export const SHARE_OUTCOMES: Partial<Record<ShareOutcome, string>> = {
  copied: 'Link copied',
  failed: 'Could not copy. Select the link and copy it.',
};

export const canShare = () => typeof navigator.share === 'function';

export async function shareLink(url: string, text: string): Promise<ShareOutcome> {
  if (canShare()) {
    try {
      await navigator.share({ text, url });
      return 'shared';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return 'closed';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
