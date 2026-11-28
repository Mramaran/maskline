import type { Span } from "@newmean-ai/pii";

/**
 * Function words the model sometimes pulls into a span's edge ("at arjun@acme.io", "Meet Arjun Mehta").
 * None of them identifies anyone, so leaving them out of the placeholder keeps the sentence intact for the AI.
 */
const EDGE_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "at", "on", "to", "from", "with", "via", "by", "for", "of", "in", "into",
  "is", "was", "are", "be", "it", "me", "my", "your", "his", "her", "their", "our",
  "call", "meet", "email", "mail", "ring", "text", "ping", "message", "ask", "tell", "contact", "phone", "visit",
  "dear", "hi", "hello", "hey", "thanks", "cc", "bcc",
]);

const WORD = /\S+/g;
const bare = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** Model spans without leading or trailing function words. Spans from lists or the vault are exact and stay as they are. */
export function tightenSpans<S extends Span>(text: string, spans: readonly S[]): S[] {
  return spans.map((s) => {
    if (s.source !== "model" && s.source !== "model+regex") return s;
    const words = [...text.slice(s.start, s.end).matchAll(WORD)].map((m) => ({ a: s.start + m.index!, b: s.start + m.index! + m[0].length, w: m[0] }));
    let i = 0;
    let j = words.length - 1;
    while (i < j && EDGE_WORDS.has(bare(words[i].w))) i++;
    while (j > i && EDGE_WORDS.has(bare(words[j].w))) j--;
    if (words.length === 0 || (i === 0 && j === words.length - 1)) return s;
    return { ...s, start: words[i].a, end: words[j].b };
  });
}
