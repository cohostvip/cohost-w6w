/**
 * DICE ids are Relay global ids: base64 of `<Type>:<id>` (`T3JkZXI6NjE1MjI4MDU=` is
 * `Order:61522805`). Only the order number shows the inner id; URNs and `source.externalId`
 * keep the id DICE's API takes back.
 *
 * Decoded by hand: the w6w sandbox is a neutral platform, so neither `atob` nor `Buffer` is promised.
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeBase64(value: string): string | undefined {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) return undefined;
  const body = value.replace(/=+$/, "");
  let bits = 0;
  let buffer = 0;
  let out = "";
  for (const char of body) {
    buffer = (buffer << 6) | ALPHABET.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return out;
}

/**
 * The inner id of a Relay global id of the given type (`Order`, `Ticket`, …), or `undefined`
 * when the value is not one (a plain id such as a ticket type's `1459653`).
 */
export function relayInnerId(value: string, type: string): string | undefined {
  const decoded = decodeBase64(value);
  const prefix = `${type}:`;
  if (!decoded?.startsWith(prefix)) return undefined;
  const inner = decoded.slice(prefix.length);
  return /^[A-Za-z0-9_-]+$/.test(inner) ? inner : undefined;
}
