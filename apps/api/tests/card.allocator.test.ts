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
    expect(allocator.isValid('A0')).toBe(false); // uppercase integer keys still require their full integer part
    expect(allocator.isValid('Zz')).toBe(true);
    expect(allocator.isValid('ZYz')).toBe(true);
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

  // --- PBI-013: allocateBetween tests ---
  describe('PBI-013: allocateBetween', () => {
    it('allocates initial key "a0" when both boundaries are null', async () => {
      const key = await allocator.allocateBetween(null, null);
      expect(key).toBe('a0');
      expect(allocator.isValid(key)).toBe(true);
    });

    it('allocates strictly after prevKey when nextKey is null', async () => {
      const key = await allocator.allocateBetween('a0', null);
      expect(key).toBe('a1');
      expect(allocator.compare(key, 'a0')).toBe(1);
      expect('a0' < key).toBe(true);
    });

    it('allocates strictly between adjacent keys "a0" and "a1"', async () => {
      const mid = await allocator.allocateBetween('a0', 'a1');
      expect(mid).toBe('a0V');
      expect(allocator.isValid(mid)).toBe(true);
      expect(allocator.compare('a0', mid)).toBe(-1);
      expect(allocator.compare(mid, 'a1')).toBe(-1);
      expect('a0' < mid && mid < 'a1').toBe(true);
    });

    it('allocates strictly between a prefix and fractional key ("a0" and "a0V")', async () => {
      const mid = await allocator.allocateBetween('a0', 'a0V');
      expect(mid).toBe('a0F');
      expect(allocator.isValid(mid)).toBe(true);
      expect('a0' < mid && mid < 'a0V').toBe(true);
    });

    it('allocates strictly between fractional key and next integer ("a0V" and "a1")', async () => {
      const mid = await allocator.allocateBetween('a0V', 'a1');
      expect(mid).toBe('a0k');
      expect(allocator.isValid(mid)).toBe(true);
      expect('a0V' < mid && mid < 'a1').toBe(true);
    });

    it('allocates integer midpoint when gap is greater than 1 ("a0" and "a2")', async () => {
      const mid = await allocator.allocateBetween('a0', 'a2');
      expect(mid).toBe('a1');
      expect('a0' < mid && mid < 'a2').toBe(true);
    });

    it('allocates correctly across rollover boundary ("az" and "b10")', async () => {
      const mid = await allocator.allocateBetween('az', 'b10');
      expect(mid).toBe('azV');
      expect(allocator.isValid(mid)).toBe(true);
      expect('az' < mid && mid < 'b10').toBe(true);
    });

    it('allocates strictly before nextKey when prevKey is null and nextKey > "a0"', async () => {
      const beforeA1 = await allocator.allocateBetween(null, 'a1');
      expect(allocator.isValid(beforeA1)).toBe(true);
      expect(allocator.compare(beforeA1, 'a1')).toBe(-1);
      expect(beforeA1 < 'a1').toBe(true);

      const beforeA0V = await allocator.allocateBetween(null, 'a0V');
      expect(allocator.isValid(beforeA0V)).toBe(true);
      expect(beforeA0V < 'a0V').toBe(true);
    });

    it('allocates a valid uppercase fractional key before the minimum positive key "a0"', async () => {
      const beforeA0 = await allocator.allocateBetween(null, 'a0');
      expect(beforeA0).toBe('Zz');
      expect(allocator.isValid(beforeA0)).toBe(true);
      expect(beforeA0 < 'a0').toBe(true);
      await expect(allocator.allocateAfter(beforeA0)).resolves.toBe('a0');
    });

    it('continues allocating before uppercase keys and between the uppercase and lowercase ranges', async () => {
      await expect(allocator.allocateBetween(null, 'Zz')).resolves.toBe('Zy');
      await expect(allocator.allocateBetween(null, 'ZzV')).resolves.toBe('Zz');
      await expect(allocator.allocateBetween('Zz', 'a0')).resolves.toBe('ZzV');
      await expect(allocator.allocateBetween('Zy', 'Zz')).resolves.toBe('ZyV');
    });

    it('reports the boundary when no key exists between a key and its zero-extension', async () => {
      await expect(allocator.allocateBetween('a0', 'a00')).rejects.toThrow('Key boundary reached');
      await expect(allocator.allocateBetween('a00', 'a000')).rejects.toThrow('Key boundary reached');
    });

    it('rejects invalid parameters in allocateBetween', async () => {
      await expect(allocator.allocateBetween('invalid', 'a1')).rejects.toThrow('Invalid prevKey');
      await expect(allocator.allocateBetween('a0', 'invalid')).rejects.toThrow('Invalid nextKey');
      await expect(allocator.allocateBetween('a1', 'a0')).rejects.toThrow('prevKey must be strictly less than nextKey');
      await expect(allocator.allocateBetween('a0', 'a0')).rejects.toThrow('prevKey must be strictly less than nextKey');
    });

    it('Stress Test: performs 50 consecutive insertions into the exact same slot without collision', async () => {
      let a = 'a0';
      let b = 'a1';
      for (let i = 0; i < 50; i++) {
        const mid = await allocator.allocateBetween(a, b);
        expect(allocator.isValid(mid)).toBe(true);
        expect(a < mid).toBe(true);
        expect(mid < b).toBe(true);
        expect(allocator.compare(a, mid)).toBe(-1);
        expect(allocator.compare(mid, b)).toBe(-1);
        b = mid; // insert closer and closer to left boundary
      }
    });
  });

  // --- PBI-013: rebalance tests ---
  describe('PBI-013: rebalance', () => {
    it('returns empty array when count is <= 0', () => {
      expect(allocator.rebalance(0)).toEqual([]);
      expect(allocator.rebalance(-5)).toEqual([]);
    });

    it('generates evenly spaced keys starting from "a0"', () => {
      const keys = allocator.rebalance(5);
      expect(keys).toEqual(['a0', 'a1', 'a2', 'a3', 'a4']);
      for (const k of keys) {
        expect(allocator.isValid(k)).toBe(true);
      }
    });

    it('generates strictly increasing keys across rollover', () => {
      const keys = allocator.rebalance(65);
      expect(keys).toHaveLength(65);
      expect(keys[0]).toBe('a0');
      expect(keys[61]).toBe('az');
      expect(keys[62]).toBe('b10');
      expect(keys[63]).toBe('b11');

      for (let i = 1; i < keys.length; i++) {
        expect(keys[i - 1] < keys[i]).toBe(true);
        expect(allocator.compare(keys[i - 1], keys[i])).toBe(-1);
      }
    });
  });
});
