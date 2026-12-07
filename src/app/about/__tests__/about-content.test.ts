// F1-22: the About page text files (content/about/*.md) stay complete and in step.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkCjkFriendly from "remark-cjk-friendly";
import { describe, expect, it } from "vitest";
import { parseAbout } from "../content";
import { ABOUT_SECTIONS } from "../sections";

const LANGS = ["en", "fr", "ja"] as const;
const read = (lang: string) => readFileSync(join(process.cwd(), "content/about", `${lang}.md`), "utf8");
const ids = ABOUT_SECTIONS.map((s) => s.id);

describe("parseAbout", () => {
    it("splits on '## Title {#id}' and ignores what comes before", () => {
        const md = "<!-- note -->\n## One {#a}\n\nText **one**.\n\n## Two {#b}\n- x\n";
        expect(parseAbout(md)).toEqual([
            { id: "a", title: "One", body: "Text **one**." },
            { id: "b", title: "Two", body: "- x" },
        ]);
    });
});

describe.each(LANGS)("content/about/%s.md", (lang) => {
    const sections = parseAbout(read(lang));

    it("has exactly the sections of sections.ts, in the same order", () => {
        expect(sections.map((s) => s.id)).toEqual(ids);
    });

    it("has a title and a text for every section", () => {
        for (const s of sections) {
            expect(s.title, s.id).not.toBe("");
            expect(s.body, s.id).not.toBe("");
        }
    });

    it("renders without leftover Markdown symbols", () => {
        for (const s of sections) {
            const html = renderToStaticMarkup(
                createElement(ReactMarkdown, { remarkPlugins: [remarkCjkFriendly] }, s.body)
            );
            expect(html, s.id).not.toContain("**");
        }
    });

    it("does not name a specific client project", () => {
        expect(read(lang)).not.toMatch(/Emoto/i);
    });
});
