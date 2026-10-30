import { describe, expect, it } from 'vitest';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';

describe('Fractional Card Key Allocator', () => {
  const allocator = createFractionalCardKeyAllocator();

  it('allocates the initial key "a0" when list is empty (null)', async () => {
    const key = await allocator.allocateAfter(null);
    expect(key).toBe('a0');
    expect(allocator.isValid(key)).toBe(true);
  });

  it('allocates sequential keys in Base62 order', async () => {
    let current: string | null = null;
    const keys: string[] = [];
    for (let i = 0; i < 62; i++) {
      current = await allocator.allocateAfter(current);
      keys.push(current);
      expect(allocator.isValid(current)).toBe(true);
      if (keys.length > 1) {
        const prev = keys[keys.length - 2];
        expect(allocator.compare(current, prev)).toBe(1);
        expect(allocator.compare(prev, current)).toBe(-1);
        expect(prev < current).toBe(true);
      }
    }
    expect(keys[0]).toBe('a0');
    expect(keys[1]).toBe('a1');
    expect(keys[61]).toBe('az');
  });

  it('rolls over correctly from "az" to "b10"', async () => {
    const next = await allocator.allocateAfter('az');
    expect(next).toBe('b10');
    expect(allocator.isValid(next)).toBe(true);
    expect(allocator.compare(next, 'az')).toBe(1);
    expect('az' < next).toBe(true);
  });

  it('rolls over correctly from "bzz" to "c100"', async () => {
    const next = await allocator.allocateAfter('bzz');
    expect(next).toBe('c100');
    expect(allocator.isValid(next)).toBe(true);
    expect(allocator.compare(next, 'bzz')).toBe(1);
    expect('bzz' < next).toBe(true);
  });

  it('strictly validates keys with isValid', () => {
    expect(allocator.isValid('a0')).toBe(true);
    expect(allocator.isValid('az')).toBe(true);
    expect(allocator.isValid('b10')).toBe(true);
    expect(allocator.isValid('c100')).toBe(true);

    expect(allocator.isValid(null)).toBe(false);
    expect(allocator.isValid(undefined)).toBe(false);
    expect(allocator.isValid(123)).toBe(false);
    expect(allocator.isValid('')).toBe(false);
    expect(allocator.isValid('a')).toBe(false); // head 'a' requires at least 1 digit
    expect(allocator.isValid('b1')).toBe(false); // head 'b' requires at least 2 digits
    expect(allocator.isValid('A0')).toBe(false); // head must be lower case a-z
    expect(allocator.isValid('0a')).toBe(false);
    expect(allocator.isValid('a!')).toBe(false);
    expect(allocator.isValid('a ')).toBe(false);
  });

  it('satisfies total ordering properties with compare', () => {
    expect(allocator.compare('a0', 'a0')).toBe(0);
    expect(allocator.compare('a0', 'a1')).toBe(-1);
    expect(allocator.compare('a1', 'a0')).toBe(1);
    expect(allocator.compare('az', 'b10')).toBe(-1);
    expect(allocator.compare('b10', 'az')).toBe(1);
  });

  it('rejects allocating after an invalid key', async () => {
    await expect(allocator.allocateAfter('invalid')).rejects.toThrow('Invalid key');
    await expect(allocator.allocateAfter('123')).rejects.toThrow('Invalid key');
  });
});
