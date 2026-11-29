/** `1 finding`, `2 findings`: a count with an English word, plural by adding `s`. */
export const plural = (count: number, word: string): string =>
  `${String(count)} ${word}${count === 1 ? "" : "s"}`;
