import { PING, PONG } from '@fourfold/protocol';

const IDLE_MS = 10_000;
const MOVE_MS = 3000;
const PONG_MS = 5000;
const JOIN_MS = 8000;
const FIRST_DELAYS_MS = [500, 1000, 2000, 4000];
const SOON_EVERY_MS = 5000;
const SOON_MS = 60_000;
const LATER_EVERY_MS = 15_000;
const HIDDEN_EVERY_MS = 60_000;
/** Not a normal close, so the server keeps what belongs to the socket. */
const DEAD_CLOSE_CODE = 4001;
const CONNECTING = 0;
const OPEN = 1;

export type LiveSocket = {
  send(data: string): boolean;
  joined(): void;
  moved(): void;
  answered(): void;
  close(): void;
};

const hidden = (): boolean => document.visibilityState === 'hidden';

export function createLiveSocket(options: {
  url: string;
  open: (url: string) => WebSocket;
  opened: (socket: WebSocket) => void;
  message: (data: string) => void;
  lost: (code?: number) => void;
}): LiveSocket {
  let socket: WebSocket | null = null;
  let madeAt = 0;
  let lostAt: number | null = null;
  let attempts = 0;
  let isJoined = false;
  let closed = false;
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let moveTimer: ReturnType<typeof setTimeout> | undefined;
  let pongTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  function settle(): void {
    clearTimeout(idleTimer);
    clearTimeout(pongTimer);
    pongTimer = undefined;
  }

  function answered(): void {
    clearTimeout(moveTimer);
    moveTimer = undefined;
  }

  function quiet(): void {
    settle();
    answered();
  }

  /** Does not wait for the `close` event, which can take minutes on a dead connection. */
  function letGo(code?: number): void {
    quiet();
    clearTimeout(joinTimer);
    clearTimeout(retryTimer);
    isJoined = false;
    const current = socket;
    socket = null;
    current?.close(code);
  }

  function drop(code?: number): void {
    letGo(DEAD_CLOSE_CODE);
    lostAt ??= Date.now();
    const every = Date.now() - lostAt < SOON_MS ? SOON_EVERY_MS : LATER_EVERY_MS;
    const wait = FIRST_DELAYS_MS[attempts] ?? Math.max(0, madeAt + every - Date.now());
    attempts += 1;
    retryTimer = setTimeout(attempt, wait);
    options.lost(code);
  }

  function attempt(): void {
    const rest = madeAt + HIDDEN_EVERY_MS - Date.now();
    if (hidden() && rest > 0) {
      retryTimer = setTimeout(attempt, rest);
    } else {
      connect();
    }
  }

  function ping(): void {
    if (!isJoined || hidden() || pongTimer !== undefined || socket?.readyState !== OPEN) return;
    socket.send(PING);
    pongTimer = setTimeout(() => drop(), PONG_MS);
  }

  function heard(): void {
    settle();
    if (isJoined && !hidden()) idleTimer = setTimeout(ping, IDLE_MS);
  }

  function connect(): void {
    const current = options.open(options.url);
    socket = current;
    madeAt = Date.now();
    joinTimer = setTimeout(() => drop(), JOIN_MS);
    current.addEventListener('open', () => {
      if (current === socket) options.opened(current);
    });
    current.addEventListener('message', (event) => {
      if (current !== socket) return;
      heard();
      const data = String((event as MessageEvent).data);
      if (data !== PONG) options.message(data);
    });
    current.addEventListener('close', (event) => {
      if (current === socket) drop((event as CloseEvent).code);
    });
  }

  function retryNow(): void {
    if (closed) return;
    /* A first socket that is still connecting is as new as a next one. */
    if (socket !== null && (lostAt === null || socket.readyState !== CONNECTING)) {
      ping();
      return;
    }
    letGo(DEAD_CLOSE_CODE);
    attempts = 0;
    lostAt = Date.now();
    connect();
  }

  function visibility(): void {
    /* A frozen page would find the time of its ping over when it wakes. */
    if (hidden()) quiet();
    else retryNow();
  }

  function offline(): void {
    if (socket !== null) drop();
  }

  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pageshow', retryNow);
  window.addEventListener('online', retryNow);
  window.addEventListener('offline', offline);
  connect();

  return {
    send(data) {
      if (socket?.readyState !== OPEN) return false;
      socket.send(data);
      return true;
    },
    joined() {
      clearTimeout(joinTimer);
      attempts = 0;
      lostAt = null;
      isJoined = true;
      heard();
    },
    moved() {
      /* A wait that runs is not started again: it counts from the first move. */
      if (!isJoined || moveTimer !== undefined) return;
      moveTimer = setTimeout(() => {
        moveTimer = undefined;
        ping();
      }, MOVE_MS);
    },
    answered,
    close() {
      closed = true;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pageshow', retryNow);
      window.removeEventListener('online', retryNow);
      window.removeEventListener('offline', offline);
      letGo();
    },
  };
}
