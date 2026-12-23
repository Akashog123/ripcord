import assert from 'node:assert/strict';
import { syncBuiltinESMExports } from 'node:module';
import net, { type Socket } from 'node:net';
import tls, { type TLSSocket } from 'node:tls';

function check(options: unknown): void {
  const host = typeof options === 'object' && options !== null && 'host' in options ? options.host : undefined;
  assert.equal(host, '127.0.0.1', 'DRILL tried to contact a non-loopback host');
}
net.connect = new Proxy(net.connect, { apply(target, receiver: unknown, args: unknown[]): Socket {
  check(args[0]);
  return Reflect.apply(target, receiver, args) as Socket;
} });
tls.connect = new Proxy(tls.connect, { apply(target, receiver: unknown, args: unknown[]): TLSSocket {
  check(args[0]);
  return Reflect.apply(target, receiver, args) as TLSSocket;
} });
const fetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  assert.equal(url.hostname, '127.0.0.1', 'DRILL tried to fetch a non-loopback URL');
  return fetch(input, init);
};
syncBuiltinESMExports();
