export const size = (bytes: number | null | undefined) =>
  !bytes ? "" : bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${(bytes / 1e6).toFixed(0)} MB`;

export function ago(date: string) {
  const days = (Date.now() - Date.parse(date)) / 864e5;
  if (!(days >= 0)) return "";
  if (days < 1) return "today";
  if (days < 31) return `${Math.floor(days)} d ago`;
  if (days < 365) return `${Math.floor(days / 30)} mo ago`;
  return `${Math.floor(days / 365)} y ago`;
}

export const pad = (n: number) => String(n).padStart(2, "0");

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** [first sentence, the rest]: settings show the first and keep the rest behind an info button. */
export function firstSentence(text: string): [string, string] {
  const m = text.match(/^(.+?(?<!\b(?:e\.g|i\.e|etc))[.!?])\s+(.+)$/s);
  return m ? [m[1], m[2]] : [text, ""];
}
