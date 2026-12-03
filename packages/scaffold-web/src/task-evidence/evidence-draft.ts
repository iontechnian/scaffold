import type { AddEvidenceInput, AssetDTO } from "../api";

/**
 * The add-evidence form's state, outside React (docs/suite/evidence.md §6): a title, an optional
 * summary and sections, each kept as the form's fields (strings) until it's turned into
 * `add_evidence`'s input by `toAddInput`. Every change returns a new draft.
 */

/** An uploaded file in an image list: the ready asset the PUT returned, so it shows at once. */
export interface DraftAsset {
  /** `asset://ast_...` */
  uri: string;
  name: string;
  content_url: string;
  media_type: string;
  caption: string;
}

/** Which asset list of a section: a before/after's sides, or an images section's one list. */
export type AssetSide = "before" | "after" | "images";

interface Base {
  /** Identifies the section while it's edited, so an upload finishing late lands in the right one. */
  key: string;
  title: string;
}
export type DraftSection =
  | (Base & { kind: "before_after"; before: DraftAsset[]; after: DraftAsset[]; caption: string })
  | (Base & { kind: "images"; images: DraftAsset[]; caption: string })
  | (Base & { kind: "test_run"; command: string; passed: boolean; exit_code: string; summary: string; output: string })
  | (Base & { kind: "note"; markdown: string })
  | (Base & { kind: "link"; url: string; label: string });

export type DraftKind = DraftSection["kind"];

export interface EvidenceDraft {
  title: string;
  summary: string;
  sections: DraftSection[];
}

/** The kinds the form offers, in the order of its menu, with their labels. */
export const DRAFT_KINDS: { kind: DraftKind; label: string }[] = [
  { kind: "before_after", label: "Before / after" },
  { kind: "images", label: "Images" },
  { kind: "test_run", label: "Test run" },
  { kind: "note", label: "Note" },
  { kind: "link", label: "Link" },
];

let next = 0;
const key = () => `s${++next}`;

export const emptyDraft = (): EvidenceDraft => ({ title: "", summary: "", sections: [] });

export function emptySection(kind: DraftKind): DraftSection {
  const base = { key: key(), title: "" };
  switch (kind) {
    case "before_after":
      return { ...base, kind, before: [], after: [], caption: "" };
    case "images":
      return { ...base, kind, images: [], caption: "" };
    case "test_run":
      return { ...base, kind, command: "", passed: true, exit_code: "", summary: "", output: "" };
    case "note":
      return { ...base, kind, markdown: "" };
    case "link":
      return { ...base, kind, url: "", label: "" };
  }
}

export const draftAsset = (a: AssetDTO): DraftAsset => ({ uri: a.uri, name: a.title ?? a.filename, content_url: a.content_url, media_type: a.media_type, caption: "" });

/** Replaces the section with this key (a no-op when it's gone). */
export function updateSection(draft: EvidenceDraft, sectionKey: string, change: (s: DraftSection) => DraftSection): EvidenceDraft {
  return { ...draft, sections: draft.sections.map((s) => (s.key === sectionKey ? change(s) : s)) };
}

export const removeSection = (draft: EvidenceDraft, sectionKey: string): EvidenceDraft => ({ ...draft, sections: draft.sections.filter((s) => s.key !== sectionKey) });

/** Moves a section one place up (-1) or down (+1); a no-op at either end. */
export function moveSection(draft: EvidenceDraft, sectionKey: string, by: -1 | 1): EvidenceDraft {
  const i = draft.sections.findIndex((s) => s.key === sectionKey);
  const j = i + by;
  if (i < 0 || j < 0 || j >= draft.sections.length) return draft;
  const sections = [...draft.sections];
  [sections[i], sections[j]] = [sections[j]!, sections[i]!];
  return { ...draft, sections };
}

/** The asset list a side names, for a section that has it. */
export function assetsOf(s: DraftSection, side: AssetSide): DraftAsset[] | null {
  if (s.kind === "before_after" && side !== "images") return s[side];
  if (s.kind === "images" && side === "images") return s.images;
  return null;
}

/** Changes one side's list of a section; a no-op when the section (or the side) is gone. */
export function updateAssets(draft: EvidenceDraft, sectionKey: string, side: AssetSide, change: (list: DraftAsset[]) => DraftAsset[]): EvidenceDraft {
  return updateSection(draft, sectionKey, (s) => {
    const list = assetsOf(s, side);
    return list ? ({ ...s, [side]: change(list) } as DraftSection) : s;
  });
}

/** A change to a section's own fields (never its key, kind or asset lists, which have their own changes). */
export type SectionPatch = Partial<DraftSection extends infer S ? (S extends DraftSection ? Omit<S, "key" | "kind" | AssetSide> : never) : never>;

/**
 * The form's changes, each applied to the draft as it is now (the form passes them to a functional
 * `setDraft`), so an upload that lands between a render and a keystroke is never written over by a
 * copy of the section taken before it.
 */
export const patchSection = (draft: EvidenceDraft, sectionKey: string, patch: SectionPatch): EvidenceDraft =>
  updateSection(draft, sectionKey, (s) => ({ ...s, ...patch }) as DraftSection);

/** Sets the caption of one asset of a list, by its position. */
export const setCaption = (draft: EvidenceDraft, sectionKey: string, side: AssetSide, index: number, caption: string): EvidenceDraft =>
  updateAssets(draft, sectionKey, side, (list) => list.map((a, j) => (j === index ? { ...a, caption } : a)));

/** Takes one asset out of a list, by its position (uploads only ever append, so positions hold). */
export const removeAsset = (draft: EvidenceDraft, sectionKey: string, side: AssetSide, index: number): EvidenceDraft =>
  updateAssets(draft, sectionKey, side, (list) => list.filter((_, j) => j !== index));

const opt = (s: string) => (s.trim() ? s.trim() : undefined);
const refs = (list: DraftAsset[]) => list.map((a) => ({ asset: a.uri, caption: opt(a.caption) }));

export type SectionInput = AddEvidenceInput["sections"][number];

/** One section as add_evidence takes it, or what's missing, in words for the form. */
function sectionInput(s: DraftSection, n: number): SectionInput | string {
  const title = opt(s.title);
  const where = `Section ${n}${title ? ` (${title})` : ""}`;
  switch (s.kind) {
    case "before_after":
      if (!s.before.length || !s.after.length) return `${where}: add at least one image on each side.`;
      return { kind: s.kind, title, before: refs(s.before), after: refs(s.after), caption: opt(s.caption) };
    case "images":
      if (!s.images.length) return `${where}: add at least one image.`;
      return { kind: s.kind, title, images: refs(s.images), caption: opt(s.caption) };
    case "test_run": {
      if (!s.command.trim()) return `${where}: give the command that was run.`;
      const code = s.exit_code.trim();
      if (code && !/^-?\d+$/.test(code)) return `${where}: the exit code is a whole number.`;
      return { kind: s.kind, title, command: s.command.trim(), passed: s.passed, exit_code: code ? Number(code) : undefined, summary: opt(s.summary), output: s.output.trim() ? s.output : undefined };
    }
    case "note":
      if (!s.markdown.trim()) return `${where}: write the note.`;
      return { kind: s.kind, title, markdown: s.markdown };
    case "link":
      if (!s.url.trim()) return `${where}: give the link.`;
      return { kind: s.kind, title, url: s.url.trim(), label: opt(s.label) };
  }
}

/**
 * The draft as add_evidence's input (without the task), or the first thing missing, in words. The
 * server checks the rest (link schemes, sizes) and its message is shown as it comes.
 */
export function toAddInput(draft: EvidenceDraft): { input: Omit<AddEvidenceInput, "task"> } | { problem: string } {
  if (!draft.title.trim()) return { problem: "Give the evidence a title: what it proves." };
  if (!draft.sections.length) return { problem: "Add at least one section." };
  const sections: SectionInput[] = [];
  for (const [i, s] of draft.sections.entries()) {
    const out = sectionInput(s, i + 1);
    if (typeof out === "string") return { problem: out };
    sections.push(out);
  }
  return { input: { title: draft.title.trim(), summary: opt(draft.summary), sections } };
}

/**
 * Splits picked or dropped files into the images and videos a before/after or images section takes
 * (D44 (2): logs go in a test run's output or a link) and the names of the rest, refused before upload.
 */
export function mediaFiles(files: Iterable<File>): { accepted: File[]; refused: string[] } {
  const accepted: File[] = [];
  const refused: string[] = [];
  for (const f of files) {
    if (/^(image|video)\//.test(f.type)) accepted.push(f);
    else refused.push(f.name);
  }
  return { accepted, refused };
}
