// A copy of a text for matching only, so that invisible and look-alike characters cannot hide a private value.

/** Where the digits 0 to 9 start in other scripts: Arabic, Persian, then Devanagari to Malayalam. */
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/u;
const SPACE = /[\p{Zs}\t\v\f]/u;
const DASH = /\p{Pd}/u;
const MINUS = 0x2212;
/** Text that is already its own plain copy. */
const PLAIN = /^[\n\r -~]*$/;

function plainChar(char: string): string {
  if (INVISIBLE.test(char)) return "";
  if (SPACE.test(char)) return " ";
  const code = char.codePointAt(0)!;
  if (DASH.test(char) || code === MINUS) return "-";
  const zero = ZEROS.find((z) => code >= z && code < z + 10);
  // NFKC turns full-width and other compatibility forms into the usual character, or characters.
  return zero === undefined ? char.normalize("NFKC") : String(code - zero);
}

/** `start` and `end` turn the start and the end of a match in the copy into offsets in the original text. */
export function plainCopy(text: string): { text: string; start: (at: number) => number; end: (at: number) => number } {
  if (PLAIN.test(text)) return { text, start: (at) => at, end: (at) => at };
  const known = new Map<string, string>();
  const out: string[] = [];
  const from: number[] = [];
  const to: number[] = [];
  let at = 0;
  for (const char of text) {
    let plain = known.get(char);
    if (plain === undefined) known.set(char, (plain = plainChar(char)));
    const next = at + char.length;
    for (let i = 0; i < plain.length; i++) {
      from.push(at);
      to.push(next);
    }
    out.push(plain);
    at = next;
  }
  return { text: out.join(""), start: (i) => from[i], end: (i) => to[i - 1] };
}
