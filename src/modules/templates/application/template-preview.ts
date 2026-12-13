export type TemplatePreview = {
  rendered: string;
  missingVariables: readonly string[];
};

/** Named placeholders ({{firstName}}) and provider positional ones ({{1}}). */
const placeholder = /{{\s*([A-Za-z_][A-Za-z0-9_]*|[1-9][0-9]*)\s*}}/g;

export function renderTemplatePreview(body: string, variables: Readonly<Record<string, string | undefined>>): TemplatePreview {
  const missingVariables = new Set<string>();
  const rendered = body.replace(placeholder, (match, name: string) => {
    const value = variables[name];
    if (value === undefined || value === "") {
      missingVariables.add(name);
      return match;
    }
    return value;
  });
  return { rendered, missingVariables: [...missingVariables] };
}
