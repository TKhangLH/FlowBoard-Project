import type { FractionalCardKeyAllocator } from './card.contracts.js';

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

function calculateMidpoint(left: string, right: string): string {
  let l = 0;
  while (l < left.length && l < right.length && left[l] === right[l]) {
    l++;
  }
  const prefix = left.slice(0, l);

  // Case 1: left is a prefix of right (e.g. left = 'a0', right = 'a0V')
  if (l === left.length) {
    if (l === right.length) {
      throw new Error(`Key boundary reached: no key exists between '${left}' and '${right}'. Rebalance required.`);
    }
    const charB = right[l];
    const valB = DIGIT_MAP.get(charB)!;
    if (valB > 1n) {
      const mid = valB / 2n;
      return left + BASE62[Number(mid)];
    }
    if (valB === 1n) {
      return left + '0V';
    }
    // valB === 0: recurse into next fractional position
    return calculateMidpoint(left + '0', right);
  }

  // Case 2: left is not a prefix of right
  const charA = left[l];
  const charB = right[l];
  const valA = DIGIT_MAP.get(charA)!;
  const valB = DIGIT_MAP.get(charB)!;

  // Subcase 2a: There is at least 1 Base62 digit between charA and charB
  if (valB - valA > 1n) {
    const mid = (valA + valB) / 2n;
    return prefix + BASE62[Number(mid)];
  }

  // Subcase 2b: Adjacent characters (e.g. '0' and '1', or 'a' and 'b')
  const prefixWithA = prefix + charA;
  const remA = left.slice(l + 1);

  if (remA.length === 0) {
    // left ends at charA (e.g. left = 'a0', right = 'a1')
    return prefixWithA + 'V';
  }

  const firstRem = remA[0];
  const valRem = DIGIT_MAP.get(firstRem)!;
  if (valRem < 61n) {
    const midRem = (valRem + 62n) / 2n;
    return prefixWithA + BASE62[Number(midRem)];
  }

  return prefixWithA + remA + 'V';
}

function decrementUppercaseInteger(value: string): string {
  const head = value[0];
  const digits = value.slice(1).split('');
  for (let i = digits.length - 1; i >= 0; i--) {
    const digit = DIGIT_MAP.get(digits[i])!;
    if (digit > 0n) {
      digits[i] = BASE62[Number(digit - 1n)];
      return head + digits.join('');
    }
    digits[i] = BASE62[61];
  }
  if (head === 'A') throw new Error('Key boundary reached: no key exists before the minimum key.');
  const previousHead = String.fromCharCode(head.charCodeAt(0) - 1);
  if (previousHead < 'Z') digits.push(BASE62[61]);
  else digits.pop();
  return previousHead + digits.join('');
}

export function createFractionalCardKeyAllocator(): FractionalCardKeyAllocator<string> {
  function isValidKey(value: unknown): value is string {
    if (typeof value !== 'string' || value.length < 2) return false;
    const head = value[0];
    if (head >= 'A' && head <= 'Z') {
      const integerLength = 'Z'.charCodeAt(0) - head.charCodeAt(0) + 2;
      return value.length >= integerLength
        && /^[A-Z][0-9A-Za-z]+$/.test(value)
        && value[value.length - 1] !== '0'
        && value !== `A${'0'.repeat(26)}`;
    }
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

  function getNextKey(lastKey: string): string {
    const head = lastKey[0];
    // Uppercase-headed keys are the negative integer range used before "a0".
    // The next positive integer key sorts after every key in that range.
    if (head >= 'A' && head <= 'Z') return 'a0';
    const intLength = head.charCodeAt(0) - 97 + 1;
    const digits = lastKey.slice(1, 1 + intLength);
    const currentValue = fromBase62(digits);
    const nextValue = currentValue + 1n;
    const maxForLength = BASE ** BigInt(intLength);

    if (nextValue < maxForLength) {
      return head + toBase62(nextValue, intLength);
    }

    if (head === 'z') {
      throw new Error('Fractional key space exhausted');
    }
    const nextHead = String.fromCharCode(head.charCodeAt(0) + 1);
    const nextIntLength = intLength + 1;
    return nextHead + toBase62(maxForLength, nextIntLength);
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
      return getNextKey(lastKey);
    },

    async allocateBetween(prevKey: string | null, nextKey: string | null): Promise<string> {
      if (prevKey !== null && !isValidKey(prevKey)) {
        throw new Error('Invalid prevKey provided to allocator');
      }
      if (nextKey !== null && !isValidKey(nextKey)) {
        throw new Error('Invalid nextKey provided to allocator');
      }

      // Empty list / no boundaries: initial key is 'a0'
      if (prevKey === null && nextKey === null) {
        return 'a0';
      }

      // Append to the end: strictly after prevKey
      if (prevKey !== null && nextKey === null) {
        return getNextKey(prevKey);
      }

      // Prepend to the beginning: strictly before nextKey
      if (prevKey === null && nextKey !== null) {
        if (nextKey === 'a0') {
          return 'Zz';
        }
        if (nextKey[0] >= 'A' && nextKey[0] <= 'Z') {
          const integerLength = 'Z'.charCodeAt(0) - nextKey.charCodeAt(0) + 2;
          const integerPart = nextKey.slice(0, integerLength);
          return integerPart < nextKey ? integerPart : decrementUppercaseInteger(integerPart);
        }
        return calculateMidpoint('a0', nextKey);
      }

      // Insert between prevKey and nextKey
      if (prevKey !== null && nextKey !== null) {
        if (compareKeys(prevKey, nextKey) >= 0) {
          throw new Error('prevKey must be strictly less than nextKey');
        }
        return calculateMidpoint(prevKey, nextKey);
      }

      /* c8 ignore next */
      throw new Error('Unreachable state in allocateBetween');
    },

    rebalance(count: number): string[] {
      if (count <= 0) return [];
      const result: string[] = ['a0'];
      let current = 'a0';
      for (let i = 1; i < count; i++) {
        current = getNextKey(current);
        result.push(current);
      }
      return result;
    },
  };
}
