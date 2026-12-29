import type { ReactNode } from 'react';
import styles from './AppFrame.module.css';

export function AppFrame({ children }: { children: ReactNode }) {
  return <main className={styles.frame}>{children}</main>;
}
