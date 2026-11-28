/** Value the user chose to hide -> its placeholder, `[CUSTOM_n]`. */
export type ManualMap = Map<string, string>;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function addManual(map: ManualMap, value: string): ManualMap {
  const v = value.trim();
  if (!v || map.has(v)) return map;
  const next = new Map(map);
  next.set(v, `[CUSTOM_${map.size + 1}]`);
  return next;
}

export function applyManual(text: string, map: ManualMap): string {
  if (map.size === 0) return text;
  const values = [...map.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(values.map(escapeRegExp).join("|"), "g");
  return text.replace(pattern, (hit) => map.get(hit)!);
}

export function restoreManual(text: string, map: ManualMap): string {
  let out = text;
  for (const [value, tag] of map) out = out.split(tag).join(value);
  return out;
}
