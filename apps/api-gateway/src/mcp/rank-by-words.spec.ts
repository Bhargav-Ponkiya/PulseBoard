import { rankByWords } from './rank-by-words';

const errors = [
  'Order write failed: pool exhausted',
  "TypeError: Cannot read properties of undefined (reading 'price')",
  'Payment provider timed out',
];
const rank = (query: string): string[] =>
  rankByWords(query, errors, (e) => e).map((r) => r.item);

describe('rankByWords', () => {
  it('finds errors that share words, closest first', () => {
    expect(rank('order pool exhausted')).toEqual([errors[0]]);
    expect(rank("cannot read 'price' of undefined")).toEqual([errors[1]]);
  });

  it('returns nothing for unrelated text or text without words', () => {
    expect(rank('disk is full')).toEqual([]);
    expect(rank('<uuid> :: ??')).toEqual([]);
  });
});
