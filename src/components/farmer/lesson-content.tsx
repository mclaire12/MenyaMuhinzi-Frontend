import { AlertTriangle, Info, Lightbulb, Sprout, Star } from "lucide-react";
import { Fragment, useMemo } from "react";
import { parseLesson, strongRuns, type CalloutTone } from "@/lib/lesson-format";

const calloutIcon: Record<CalloutTone, typeof Info> = {
  warning: AlertTriangle,
  tip: Lightbulb,
  key: Star,
  example: Sprout,
  note: Info,
};

function Inline({ text }: { text: string }) {
  return (
    <>
      {strongRuns(text).map((run, index) =>
        run.strong ? (
          <strong key={index}>{run.text}</strong>
        ) : (
          <Fragment key={index}>{run.text}</Fragment>
        ),
      )}
    </>
  );
}

/**
 * Lesson text as designed learning material: section headings, short paragraphs, numbered
 * steps, bullet lists and highlighted warnings, tips, key points and examples — never raw
 * Markdown symbols. Text is rendered as React text nodes (no HTML injection).
 */
export function LessonContent({
  markdown,
  size = "lg",
}: {
  markdown: string | null | undefined;
  size?: "lg" | "sm";
}) {
  const blocks = useMemo(() => parseLesson(markdown), [markdown]);
  if (!blocks.length) return null;
  return (
    <div className={`lesson-content lesson-content-${size}`}>
      {blocks.map((block, index) => {
        if (block.kind === "heading") {
          const Tag = `h${block.level}` as "h2" | "h3" | "h4";
          return (
            <Tag key={index}>
              <Inline text={block.text} />
            </Tag>
          );
        }
        if (block.kind === "paragraph") {
          return (
            <p key={index}>
              <Inline text={block.text} />
            </p>
          );
        }
        if (block.kind === "list") {
          const List = block.ordered ? "ol" : "ul";
          return (
            <List key={index} className={block.ordered ? "lesson-steps" : "lesson-bullets"}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inline text={item} />
                </li>
              ))}
            </List>
          );
        }
        const Icon = calloutIcon[block.tone];
        return (
          <aside key={index} className="lesson-callout" data-tone={block.tone}>
            <Icon aria-hidden className="lesson-callout-icon" />
            <p>
              {block.label && <b className="lesson-callout-label">{block.label}: </b>}
              <Inline text={block.text} />
            </p>
          </aside>
        );
      })}
    </div>
  );
}
