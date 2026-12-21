declare module 'ws' {
  import type { IncomingMessage } from 'node:http';
  import type { Duplex } from 'node:stream';

  export interface RawData {
    toString(): string;
  }

  export class WebSocket {
    readonly readyState: number;
    send(data: string): void;
    close(): void;
    on(event: 'message', listener: (data: RawData) => void): this;
    on(event: 'close', listener: () => void): this;
    on(event: 'error', listener: (err: Error) => void): this;
  }

  export interface WebSocketServerOptions {
    noServer?: boolean;
  }

  export class WebSocketServer {
    constructor(options?: WebSocketServerOptions);
    handleUpgrade(
      request: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      callback: (client: WebSocket, request: IncomingMessage) => void,
    ): void;
    emit(event: 'connection', ws: WebSocket, request: IncomingMessage): boolean;
    on(event: 'connection', listener: (ws: WebSocket, request: IncomingMessage) => void): this;
  }
}
