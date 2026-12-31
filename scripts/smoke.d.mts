export interface Result {
  name: string;
  error: string | null;
}
export function smoke(
  url: string,
  options?: {
    version?: string;
    fetch?: typeof globalThis.fetch;
    now?: () => number;
    sleep?: (ms: number) => Promise<unknown>;
  },
): Promise<Result[]>;
export function line(result: Result): string;
