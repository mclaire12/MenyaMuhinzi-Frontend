/**
 * Lesson text is stored as Markdown (written by the course generator or an editor).
 * This module parses it once into blocks that the app renders as styled learning material
 * (headings, numbered steps, highlighted warnings/tips/key points) and that the voice reads
 * as words only — the same parse feeds both, so what farmers see is what they hear.
 * Mirrors the backend's `lesson-speech.ts` rules.
 */

export type CalloutTone = "warning" | "tip" | "key" | "example" | "note";

export type LessonBlock =
  | { kind: "heading"; level: 2 | 3 | 4; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "callout"; tone: CalloutTone; label: string; text: string };

/** Callout labels (Kinyarwanda and English) → visual tone. */
const CALLOUT_LABELS: [RegExp, CalloutTone, string][] = [
  [/^(icyitonderwa|warning|caution|attention)$/i, "warning", "Icyitonderwa"],
  [/^(inama|tip|advice)$/i, "tip", "Inama"],
  [/^(ingenzi|ibyo kwibuka|key point|key points|important|remember)$/i, "key", "Ingenzi"],
  [/^(urugero|example)$/i, "example", "Urugero"],
  [/^(note|icyitonderwa gito)$/i, "note", "Icyitonderwa"],
];
const ADMONITIONS: Record<string, CalloutTone> = {
  warning: "warning",
  caution: "warning",
  important: "key",
  tip: "tip",
  note: "note",
  example: "example",
};
const TONE_LABEL: Record<CalloutTone, string> = {
  warning: "Icyitonderwa",
  tip: "Inama",
  key: "Ingenzi",
  example: "Urugero",
  note: "Icyitonderwa",
};

/** Keeps the words of inline Markdown, without symbols, links or HTML. */
export function plainInline(value: string): string {
  return value
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\bhttps?:\/\/\S+/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,:;!?]|$)/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/[*_#`~|>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ends a spoken line with a sentence mark so the voice pauses before the next one. */
export function asSentence(value: string): string {
  const text = value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[,;:]+$/, "");
  if (!text) return "";
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

/**
 * Inline text for display: keeps **bold** (as a marker the renderer turns into <strong>)
 * and drops everything else that would show as raw symbols.
 */
export function displayInline(value: string): string {
  return value
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/__(.+?)__/g, "**$1**")
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,:;!?]|$)/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/(^|\s)[#>|~`]+(?=\s|$)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits display text into plain and **strong** runs. */
export function strongRuns(value: string): { text: string; strong: boolean }[] {
  const runs: { text: string; strong: boolean }[] = [];
  const pattern = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index > last) runs.push({ text: value.slice(last, match.index), strong: false });
    runs.push({ text: match[1]!, strong: true });
    last = match.index + match[0].length;
  }
  if (last < value.length) runs.push({ text: value.slice(last), strong: false });
  return runs
    .map((run) => ({ ...run, text: run.text.replace(/\*\*/g, "") }))
    .filter((run) => run.text);
}

function calloutOf(body: string): { tone: CalloutTone; label: string; text: string } | null {
  const admonition = body.match(/^\[!(\w+)\]\s*(.*)$/s);
  if (admonition) {
    const tone = ADMONITIONS[admonition[1]!.toLowerCase()] ?? "note";
    return { tone, label: TONE_LABEL[tone], text: admonition[2]!.trim() };
  }
  const labelled = body.match(/^(?:\*\*|__)?([^*_:]{2,30}?)\s*:\s*(?:\*\*|__)?\s*(.*)$/s);
  if (labelled) {
    const found = CALLOUT_LABELS.find(([pattern]) => pattern.test(labelled[1]!.trim()));
    if (found) return { tone: found[1], label: labelled[1]!.trim(), text: labelled[2]!.trim() };
  }
  return null;
}

/** Markdown → lesson blocks. Unknown syntax degrades to plain paragraphs, never raw symbols. */
export function parseLesson(markdown: string | null | undefined): LessonBlock[] {
  const lines = (markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: LessonBlock[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let quote: string[] = [];
  let inCode = false;

  const flushParagraph = () => {
    const text = displayInline(paragraph.join(" "));
    if (text) blocks.push({ kind: "paragraph", text });
    paragraph = [];
  };
  const flushList = () => {
    if (list?.items.length) blocks.push({ kind: "list", ...list });
    list = null;
  };
  const flushQuote = () => {
    if (!quote.length) return;
    const body = quote.join(" ").trim();
    quote = [];
    const callout = calloutOf(body);
    if (callout) {
      const text = displayInline(callout.text);
      if (text) blocks.push({ kind: "callout", ...callout, text });
    } else {
      const text = displayInline(body);
      if (text) blocks.push({ kind: "callout", tone: "note", label: "", text });
    }
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
    flushQuote();
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) {
      flushAll();
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      paragraph.push(line);
      continue;
    }
    if (!line) {
      flushAll();
      continue;
    }
    if (/^([-*_=]\s*){3,}$/.test(line) || /^\|?\s*:?-{2,}/.test(line)) {
      flushAll();
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (heading) {
      flushAll();
      const level = Math.min(4, Math.max(2, heading[1]!.length)) as 2 | 3 | 4;
      const text = plainInline(heading[2]!);
      if (text) blocks.push({ kind: "heading", level, text });
      continue;
    }
    if (line.startsWith(">")) {
      flushParagraph();
      flushList();
      quote.push(line.replace(/^(>\s*)+/, ""));
      continue;
    }
    flushQuote();
    const item = line.match(/^([-*+•]|(\d{1,3})[.)])\s+(.*)$/);
    if (item) {
      flushParagraph();
      const ordered = Boolean(item[2]);
      const currentList = list as { ordered: boolean; items: string[] } | null;
      if (!currentList || currentList.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      const text = displayInline(item[3]!.replace(/^\[[ xX]\]\s+/, ""));
      if (text) list!.items.push(text);
      continue;
    }
    if (line.includes("|")) {
      flushList();
      const cells = line
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean);
      if (cells.length) paragraph.push(`${cells.join(" · ")}.`);
      flushParagraph();
      continue;
    }
    if (list) {
      // A continuation line of the last list item.
      const last = (list as { items: string[] }).items;
      last[last.length - 1] = `${last[last.length - 1] ?? ""} ${displayInline(line)}`.trim();
      continue;
    }
    paragraph.push(line);
  }
  flushAll();
  return blocks;
}

/** What the voice reads: the lesson title, then every block's words, each ending in a pause. */
export function lessonSpeechText(title: string, markdown: string | null | undefined): string {
  const spoken = (text: string) => asSentence(plainInline(text));
  const lines = [spoken(title)];
  for (const block of parseLesson(markdown)) {
    if (block.kind === "heading" || block.kind === "paragraph") lines.push(spoken(block.text));
    else if (block.kind === "list") lines.push(...block.items.map(spoken));
    else lines.push(spoken(block.label ? `${block.label}: ${block.text}` : block.text));
  }
  return lines.filter(Boolean).join(" ");
}
