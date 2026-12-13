import { requestJson } from "./http.js";
import type { SavedSegmentView, SegmentPayload } from "./segment-form.js";

export type NamedItem = { id: string; name: string };

export function listTags(fetcher: typeof fetch = fetch): Promise<NamedItem[]> {
  return requestJson("/api/v1/tags", {}, "Daftar tag gagal dimuat.", fetcher);
}

export function listGroups(fetcher: typeof fetch = fetch): Promise<NamedItem[]> {
  return requestJson("/api/v1/groups", {}, "Daftar grup gagal dimuat.", fetcher);
}

export function listSegments(fetcher: typeof fetch = fetch): Promise<SavedSegmentView[]> {
  return requestJson("/api/v1/segments", {}, "Daftar segment gagal dimuat.", fetcher);
}

/** Creates a segment when `id` is undefined, otherwise replaces its rule set. */
export function saveSegment(id: string | undefined, payload: SegmentPayload, fetcher: typeof fetch = fetch): Promise<SavedSegmentView> {
  return id === undefined
    ? requestJson("/api/v1/segments", { method: "POST", body: JSON.stringify(payload) }, "Segment gagal dibuat.", fetcher)
    : requestJson(`/api/v1/segments/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) }, "Segment gagal disimpan.", fetcher);
}
