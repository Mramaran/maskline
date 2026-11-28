const PLACEHOLDER = /\[[A-Z_0-9]+_\d+\]/g;

/** Every placeholder such as `[PERSON_1]` in the text, in order, repeats included. */
export const placeholdersIn = (text: string): string[] => text.match(PLACEHOLDER) ?? [];
