/**
 * Substitutes `{name}`-style placeholders in dictionary copy.
 *
 * Dictionary entries are plain strings rather than functions so the Arabic
 * and English objects can be compared structurally, which is what stops a
 * missing translation from silently falling back to English. Interpolation
 * therefore happens here, at the call site.
 */
export function fill(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : String(value);
  });
}
