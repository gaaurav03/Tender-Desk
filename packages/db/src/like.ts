/**
 * Text typed by a person, made safe for `ilike … escape '\'`: `%`, `_` and `\` match themselves instead of acting as
 * wildcards (C-08). Use with `ilike $n escape '\'`.
 */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** `%text%` with the text escaped: "contains", for `ilike $n escape '\'`. */
export function likeContains(text: string): string {
  return `%${escapeLike(text)}%`;
}
