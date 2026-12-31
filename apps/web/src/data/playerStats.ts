import { PlayerStats } from '@fourfold/protocol';
import { useEffect, useState } from 'react';
import { apiFetch } from './api';

type Loaded = { stats: PlayerStats | null; failed: boolean };

async function loadStats(): Promise<Loaded> {
  try {
    const response = await apiFetch('/api/me/stats');
    if (!response.ok) return { stats: null, failed: true };
    return { stats: PlayerStats.parse(await response.json()), failed: false };
  } catch {
    return { stats: null, failed: true };
  }
}

export function usePlayerStats(): Loaded {
  const [state, setState] = useState<Loaded>({ stats: null, failed: false });

  useEffect(() => {
    let current = true;
    void loadStats().then((loaded) => {
      if (current) setState(loaded);
    });
    return () => {
      current = false;
    };
  }, []);

  return state;
}
