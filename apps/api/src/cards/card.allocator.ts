import type { CardKeyAllocator } from './card.contracts.js';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = 62n;
const DIGIT_MAP = new Map<string, bigint>();
for (let i = 0; i < BASE62.length; i++) {
  DIGIT_MAP.set(BASE62[i], BigInt(i));
}

function toBase62(value: bigint, length: number): string {
  if (value === 0n && length === 1) return '0';
  let current = value;
  let result = '';
  while (current > 0n) {
    const remainder = Number(current % BASE);
    result = BASE62[remainder] + result;
    current = current / BASE;
  }
  return result.padStart(length, '0');
}

function fromBase62(value: string): bigint {
  let result = 0n;
  for (let i = 0; i < value.length; i++) {
    const digit = DIGIT_MAP.get(value[i]);
    if (digit === undefined) throw new Error(`Invalid Base62 digit: ${value[i]}`);
    result = result * BASE + digit;
  }
  return result;
}

export function createFractionalCardKeyAllocator(): CardKeyAllocator<string> {
  function isValidKey(value: unknown): value is string {
    if (typeof value !== 'string' || value.length < 2) return false;
    const head = value[0];
    if (head < 'a' || head > 'z') return false;
    const expectedIntLength = head.charCodeAt(0) - 97 + 1;
    if (value.length < 1 + expectedIntLength) return false;
    for (let i = 1; i < value.length; i++) {
      if (!DIGIT_MAP.has(value[i])) return false;
    }
    return true;
  }

  function compareKeys(left: string, right: string): number {
    if (left === right) return 0;
    return left < right ? -1 : 1;
  }

  return {
    isValid: isValidKey,
    compare: compareKeys,
    async allocateAfter(lastKey: string | null): Promise<string> {
      if (lastKey === null) {
        return 'a0';
      }
      if (!isValidKey(lastKey)) {
        throw new Error('Invalid key provided to allocator');
      }
      const head = lastKey[0];
      const intLength = head.charCodeAt(0) - 97 + 1;
      const digits = lastKey.slice(1, 1 + intLength);
      const currentValue = fromBase62(digits);
      const nextValue = currentValue + 1n;
      const maxForLength = BASE ** BigInt(intLength);

      if (nextValue < maxForLength) {
        return head + toBase62(nextValue, intLength);
      }

      // Rollover to the next head bucket
      if (head === 'z') {
        throw new Error('Fractional key space exhausted');
      }
      const nextHead = String.fromCharCode(head.charCodeAt(0) + 1);
      const nextIntLength = intLength + 1;
      return nextHead + toBase62(maxForLength, nextIntLength);
    },
  };
}
