import type { ServerMessage } from '@fourfold/protocol';

export class FakeSocket extends EventTarget {
  readyState = 0;
  sent: unknown[] = [];
  closedWith: number | undefined;
  constructor(readonly url: string) {
    super();
  }
  send(data: string): void {
    this.sent.push(data === 'ping' ? data : JSON.parse(data));
  }
  close(code?: number): void {
    this.readyState = 3;
    this.closedWith = code;
  }
  open(): void {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  receive(message: ServerMessage): void {
    this.frame(JSON.stringify(message));
  }
  frame(data: string): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
  drop(code = 1006): void {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent('close', { code }));
  }
}
