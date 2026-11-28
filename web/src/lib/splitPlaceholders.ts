const SPLIT = /(\[[A-Z_0-9]+_\d+\])/g;
const IS_PLACEHOLDER = /^\[[A-Z_0-9]+_\d+\]$/;

export type Part = { text: string; placeholder: boolean };

/** Text cut at every placeholder such as `[PERSON_1]`; empty parts are dropped. */
export const splitPlaceholders = (text: string): Part[] =>
  text
    .split(SPLIT)
    .filter((part) => part !== "")
    .map((part) => ({ text: part, placeholder: IS_PLACEHOLDER.test(part) }));
