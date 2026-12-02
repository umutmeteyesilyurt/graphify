import type { NetMessage } from './Protocol';

/** Minimal message transport: binary snapshots or JSON control messages. */
export interface Transport {
  send(msg: NetMessage): void;
  onMessage(fn: (msg: NetMessage) => void): () => void;
  close(): void;
  readonly open: boolean;
}

/** In-process pair of connected endpoints (tests, local tools). Delivery is async like a network. */
export class LoopbackTransport implements Transport {
  private handlers = new Set<(msg: NetMessage) => void>();
  peer: LoopbackTransport | null = null;
  open = true;
  /** Simulated one-way latency in ms (0 = next microtask). */
  latency = 0;

  static pair(latency = 0): [LoopbackTransport, LoopbackTransport] {
    const a = new LoopbackTransport();
    const b = new LoopbackTransport();
    a.peer = b;
    b.peer = a;
    a.latency = b.latency = latency;
    return [a, b];
  }

  send(msg: NetMessage) {
    const peer = this.peer;
    if (!this.open || !peer?.open) return;
    // copy binary payloads, as a real transport would
    const m = msg instanceof ArrayBuffer ? msg.slice(0) : (JSON.parse(JSON.stringify(msg)) as NetMessage);
    const deliver = () => peer.handlers.forEach((h) => h(m));
    if (this.latency > 0) setTimeout(deliver, this.latency);
    else queueMicrotask(deliver);
  }

  onMessage(fn: (msg: NetMessage) => void) {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }

  close() {
    this.open = false;
    this.handlers.clear();
  }
}

/**
 * Same-origin, cross-tab transport using BroadcastChannel: a match running in one tab can be
 * watched live from any other tab opened on `#spectate`.
 */
export class BroadcastTransport implements Transport {
  private ch: BroadcastChannel | null;
  private handlers = new Set<(msg: NetMessage) => void>();

  constructor(channel = 'nova-tactics-live') {
    this.ch = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channel) : null;
    if (this.ch) this.ch.onmessage = (e: MessageEvent) => this.handlers.forEach((h) => h(e.data as NetMessage));
  }

  get open() {
    return !!this.ch;
  }

  send(msg: NetMessage) {
    this.ch?.postMessage(msg);
  }

  onMessage(fn: (msg: NetMessage) => void) {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }

  close() {
    this.ch?.close();
    this.ch = null;
    this.handlers.clear();
  }
}
