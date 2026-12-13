/**
 * Catalog variable keys say which template component a value fills:
 * - body:          "1", "2", … (positional) or "first_name" (named)
 * - header text:   "header.1" or "header.store"
 * - header media:  "header.image" | "header.video" | "header.document" (HTTPS URL)
 * - URL button:    "button.<index>" (the button's position in the template)
 */
export type TemplateParameterFormat = "POSITIONAL" | "NAMED";

export type HeaderMediaType = "image" | "video" | "document";

export type VariableSlot =
  | { component: "body"; name: string }
  | { component: "header"; name: string }
  | { component: "header-media"; mediaType: HeaderMediaType }
  | { component: "button"; index: number };

const HEADER_PREFIX = "header.";
const BUTTON_PATTERN = /^button\.(\d+)$/;
const HEADER_MEDIA_TYPES: ReadonlySet<string> = new Set<HeaderMediaType>(["image", "video", "document"]);

export function headerVariableKey(name: string): string {
  return `${HEADER_PREFIX}${name}`;
}

export function headerMediaVariableKey(mediaType: HeaderMediaType): string {
  return `${HEADER_PREFIX}${mediaType}`;
}

export function buttonVariableKey(index: number): string {
  return `button.${index}`;
}

export function isHeaderMediaType(value: string): value is HeaderMediaType {
  return HEADER_MEDIA_TYPES.has(value);
}

export function variableSlot(key: string): VariableSlot {
  const button = BUTTON_PATTERN.exec(key);
  if (button) return { component: "button", index: Number(button[1]) };
  if (key.startsWith(HEADER_PREFIX)) {
    const name = key.slice(HEADER_PREFIX.length);
    return isHeaderMediaType(name) ? { component: "header-media", mediaType: name } : { component: "header", name };
  }
  return { component: "body", name: key };
}

/** Orders positional names numerically and leaves other names in insertion order. */
export function orderParameterNames(names: readonly string[]): readonly string[] {
  return names.every((name) => /^\d+$/.test(name)) ? [...names].sort((left, right) => Number(left) - Number(right)) : names;
}

const POSITIONAL_NAME = /^[1-9]\d*$/;

/** Positional templates fill text slots by number; named slots need parameterFormat NAMED. */
export function hasPositionalNames(keys: readonly string[]): boolean {
  return keys.every((key) => {
    const slot = variableSlot(key);
    return (slot.component !== "body" && slot.component !== "header") || POSITIONAL_NAME.test(slot.name);
  });
}
