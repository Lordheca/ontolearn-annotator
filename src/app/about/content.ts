// F1-22: splits an About page Markdown file (content/about/<lang>.md) into sections.
// A section starts with a line "## Title {#id}"; anything before the first one is ignored.
export type AboutSection = { id: string; title: string; body: string };

const HEADING = /^## (.+?)\s*\{#([a-z0-9-]+)\}\s*$/;

export function parseAbout(markdown: string): AboutSection[] {
    const sections: AboutSection[] = [];
    let current: AboutSection | null = null;
    for (const line of markdown.split(/\r?\n/)) {
        const m = HEADING.exec(line);
        if (m) {
            current = { id: m[2]!, title: m[1]!.trim(), body: "" };
            sections.push(current);
        } else if (current) {
            current.body += line + "\n";
        }
    }
    return sections.map((s) => ({ ...s, body: s.body.trim() }));
}
