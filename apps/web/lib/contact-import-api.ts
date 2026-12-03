export type ImportMapping = { phone: string; name?: string };
export type ImportPreviewRow = { rowNumber: number; status: "VALID" | "DUPLICATE" | "INVALID"; phoneE164?: string; name?: string; errors?: ReadonlyArray<{ code: string; message: string }> };
export type ImportPreview = { id: string; totalRows: number; validRows?: number; duplicateRows?: number; errorRows?: number; rows?: ReadonlyArray<ImportPreviewRow> };

export async function createPreview(input: { fileName: string; contentBase64: string; mapping: ImportMapping }, fetcher: typeof fetch = fetch): Promise<ImportPreview> {
  const response = await fetcher("/api/v1/contacts/import/previews", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body: unknown = await response.json();
  if (!response.ok) throw new Error(typeof body === "object" && body !== null && "error" in body ? String(body.error) : "Contact import preview failed.");
  return body as ImportPreview;
}

export async function commitPreview(previewId: string, fetcher: typeof fetch = fetch): Promise<{ previewId: string; imported: number; skipped: number; errors: number }> {
  const response = await fetcher(`/api/v1/contacts/import/previews/${encodeURIComponent(previewId)}/commit`, { method: "POST", credentials: "include" });
  const body: unknown = await response.json();
  if (!response.ok) throw new Error(typeof body === "object" && body !== null && "error" in body ? String(body.error) : "Contact import commit failed.");
  return body as { previewId: string; imported: number; skipped: number; errors: number };
}
