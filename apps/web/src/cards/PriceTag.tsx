import type { Color } from '@fourfold/engine';
import type { ReactNode } from 'react';
import styles from './PriceTag.module.css';

const SIGNS: Record<Color, ReactNode> = {
  pine: <path d="M5 12 5 0h2v12zM5 12 0 3l1.8-1L7 11zM7 12l5-9-1.8-1L5 11z" />,
  alder: <path d="M6 12C0 11-1 1 3.5 1L6 4l2.5-3C13 1 12 11 6 12z" />,
  rowan: (
    <path d="M5.3 12V3h1.4v9zM6 0l1.8 2L6 4 4.2 2zM0 3l5 1v2L1 5.5zM12 3 7 4v2l4-.5zM0 7.5l5 1v2L1 10zM12 7.5l-5 1v2l4-.5z" />
  ),
  hornbeam: (
    <path d="m6 0 2 2.2 2 .3-.5 2L11 6 9.5 7.5l.5 2-2 .3L6 12 4 9.8l-2-.3.5-2L1 6l1.5-1.5-.5-2 2-.3z" />
  ),
  aspen: <path d="M6 0a4.5 4.5 0 0 1 .7 8.950V12H5.3V8.950A4.5 4.5 0 0 1 6 0z" />,
  yew: (
    <path d="M5.3 0h1.4v1.5H12v2H6.7v1.7H12v2H6.7v1.7H12v2H6.7V12H5.3v-1.1H0v-2h5.3V7.2H0v-2h5.3V3.5H0v-2h5.3z" />
  ),
};

export function PriceTag({ price, color }: { price: number; color?: Color }) {
  return (
    <span
      className={`${styles.tag} ${color ? styles[color] : ''}`}
      role="img"
      aria-label={color ? `price ${price}, color ${color}` : `price ${price}`}
    >
      {price}
      {color && (
        <svg viewBox="0 0 12 12" data-sign={color} aria-hidden="true">
          {SIGNS[color]}
        </svg>
      )}
    </span>
  );
}
