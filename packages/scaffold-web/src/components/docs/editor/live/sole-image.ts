import type { SyntaxNode } from "@lezer/common";

/** The image a paragraph is made of, when it holds just that (an embed on its own line); null otherwise. */
export function soleImage(paragraph: SyntaxNode | null): SyntaxNode | null {
  if (paragraph?.name !== "Paragraph") return null;
  const image = paragraph.firstChild;
  return image?.name === "Image" && !image.nextSibling && image.from === paragraph.from && image.to === paragraph.to ? image : null;
}
