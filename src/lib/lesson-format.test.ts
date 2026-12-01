import { describe, expect, it } from "vitest";
import { lessonSpeechText, parseLesson, strongRuns } from "./lesson-format";

const generated = `Inyanya zikenera amazi ahagije kugira ngo zere neza.

## Igihe cyo kuhira

Uhira mu gitondo cyangwa nimugoroba. **Ntukuhire** ku zuba ryinshi.

1. Reba ko ubutaka bwumye.
2. Suka amazi ku *gitsinsi* cy'igihingwa
3. Ntugatose amababi.

> **Icyitonderwa:** Amazi menshi atera indwara z'imizi.

### Ibikoresho

- Indobo
- Ijerekani ifite utwobo

> **Urugero:** Mu Bugesera, abahinzi buhira kabiri mu cyumweru.

---

Soma kuri [MINAGRI](https://www.minagri.gov.rw).`;

describe("lesson format", () => {
  it("turns generated Markdown into headings, steps, bullets and highlighted callouts", () => {
    const blocks = parseLesson(generated);
    expect(blocks.map((block) => block.kind)).toEqual([
      "paragraph",
      "heading",
      "paragraph",
      "list",
      "callout",
      "heading",
      "list",
      "callout",
      "paragraph",
    ]);
    expect(blocks[3]).toEqual({
      kind: "list",
      ordered: true,
      items: [
        "Reba ko ubutaka bwumye.",
        "Suka amazi ku gitsinsi cy'igihingwa",
        "Ntugatose amababi.",
      ],
    });
    expect(blocks[4]).toMatchObject({ kind: "callout", tone: "warning", label: "Icyitonderwa" });
    expect(blocks[7]).toMatchObject({ kind: "callout", tone: "example", label: "Urugero" });
    // Nothing shows as a raw symbol (bold is kept as a marker for <strong>).
    expect(JSON.stringify(blocks).replace(/\*\*/g, "")).not.toMatch(/[#*>|`]/);
  });

  it("keeps bold words as strong runs", () => {
    expect(strongRuns("Uhira **mu gitondo** none")).toEqual([
      { text: "Uhira ", strong: false },
      { text: "mu gitondo", strong: true },
      { text: " none", strong: false },
    ]);
  });

  it("speaks the title and then only the lesson's words, with pauses", () => {
    const speech = lessonSpeechText("**Kuhira** inyanya", generated);
    expect(speech).not.toMatch(/[#*_`|>~]|https?:/);
    expect(speech.startsWith("Kuhira inyanya. Inyanya zikenera amazi")).toBe(true);
    expect(speech).toContain("Igihe cyo kuhira. Uhira mu gitondo");
    expect(speech).toContain("Suka amazi ku gitsinsi cy'igihingwa. Ntugatose amababi.");
    expect(speech).toContain("Icyitonderwa: Amazi menshi atera indwara z'imizi.");
    expect(speech).toContain("Indobo. Ijerekani ifite utwobo.");
  });

  it("handles plain text and empty lessons", () => {
    expect(parseLesson("Amazi ni ingenzi")).toEqual([
      { kind: "paragraph", text: "Amazi ni ingenzi" },
    ]);
    expect(parseLesson(null)).toEqual([]);
    expect(lessonSpeechText("Kuhira", "")).toBe("Kuhira.");
  });
});
