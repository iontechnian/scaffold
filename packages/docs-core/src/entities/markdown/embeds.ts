const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
/** `![alt](doc://...)`, with an optional `<...>` around the link and an optional title after it. */
const EMBED = /!\[(?:[^\]\\]|\\.)*\]\(\s*<?(doc:\/\/[^\s)>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
/** An inline code span: a run of backticks, then anything up to the same run. */
const CODE_SPAN = /(`+)[\s\S]*?\1/g;

/**
 * The docs a markdown page embeds, as written: `![caption](doc://arch/system-overview)`, the form
 * the web app draws a diagram for (diagram.md §6), in the order they first appear, each once.
 * Fenced code blocks and inline code spans are skipped, as the renderer shows them as code; an
 * embed of a collection (`doc://arch/`) is left out, since only a doc can be embedded. The links
 * are not checked here: `describeEmbeds` does that.
 */
export function embeddedDocLinks(md: string): string[] {
  const found = new Set<string>();
  let fence: { char: string; length: number } | null = null;
  let paragraph: string[] = [];
  const flush = () => {
    const text = paragraph.join("\n").replace(CODE_SPAN, "");
    for (const m of text.matchAll(EMBED)) if (!m[1]!.endsWith("/")) found.add(m[1]!);
    paragraph = [];
  };
  for (const line of md.split(/\r\n|\r|\n/)) {
    if (fence) {
      const close = FENCE.exec(line);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length && close[2]!.trim() === "") fence = null;
      continue;
    }
    const open = FENCE.exec(line);
    if (open && !(open[1]![0] === "`" && open[2]!.includes("`"))) {
      flush();
      fence = { char: open[1]![0]!, length: open[1]!.length };
      continue;
    }
    if (line.trim() === "") flush();
    else paragraph.push(line);
  }
  flush();
  return [...found];
}
