import type { PlayerStats } from '@fourfold/protocol';
import { pointsText } from '../cards/texts';
import { usePlayerStats } from '../data/playerStats';
import styles from './PlayerNumbers.module.css';

function streakText(streak: PlayerStats['streak']): string {
  if (!streak) return 'None';
  const { outcome, length } = streak;
  const [one, many] = outcome === 'won' ? ['win', 'wins'] : ['loss', 'losses'];
  return `${length} ${length === 1 ? one : many} in a row`;
}

const scoreText = (score: number | null) =>
  score === null ? 'None' : pointsText(Math.round(score * 10) / 10);

function rows(stats: PlayerStats): [string, string][] {
  return [
    ['Played', stats.games === 1 ? '1 game' : `${stats.games} games`],
    ['Won', String(stats.won)],
    ['Lost', String(stats.lost)],
    ['Drawn', String(stats.drawn)],
    ['Win rate', `${Math.round((stats.winRate ?? 0) * 100)}%`],
    ['Average score', scoreText(stats.averageScore)],
    ['Best score', scoreText(stats.bestScore)],
    ['Current streak', streakText(stats.streak)],
  ];
}

export function PlayerNumbers() {
  const { stats, failed } = usePlayerStats();

  if (failed) return <p role="alert">Your numbers did not load.</p>;
  if (!stats) return <p role="status">Loading your numbers…</p>;
  if (stats.games === 0) {
    return <p>Finish a game against a person and your numbers show here.</p>;
  }
  return (
    <section aria-labelledby="player-numbers">
      <h2 id="player-numbers" className={styles.title}>
        Games against people
      </h2>
      <dl className={styles.list}>
        {rows(stats).map(([term, value]) => (
          <div key={term} className={styles.row}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
