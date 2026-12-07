import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkCjkFriendly from "remark-cjk-friendly";
import en from "../../../content/about/en.md";
import fr from "../../../content/about/fr.md";
import ja from "../../../content/about/ja.md";
import { parseAbout } from "./content";
import { ABOUT_SECTIONS } from "./sections";

// F1-22: the page text lives in content/about/<lang>.md so it can be edited without touching code.
const CONTENT: Record<string, string> = { en, fr, ja };

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("About");
    return { title: t("title") };
}

const markdownComponents: Components = {
    p: ({ children }) => <p>{children}</p>,
    strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
    ol: ({ children }) => <ol className="list-decimal space-y-1 pl-6">{children}</ol>,
    ul: ({ children }) => <ul className="list-disc space-y-1 pl-6">{children}</ul>,
    li: ({ children }) => <li>{children}</li>,
    code: ({ children }) => <code className="rounded bg-muted px-1 font-mono text-xs">{children}</code>,
    pre: ({ children }) => <pre className="overflow-x-auto rounded bg-muted p-3 font-mono text-xs">{children}</pre>,
};

// Guided tour of the system for its users (experts and admins), not developers.
export default async function AboutPage() {
    const t = await getTranslations("About");
    const locale = await getLocale();
    const parsed = parseAbout(CONTENT[locale] ?? CONTENT.en!);
    const byId = new Map(parsed.map((s) => [s.id, s]));
    const sections = ABOUT_SECTIONS.flatMap((s) => {
        const content = byId.get(s.id);
        return content ? [{ ...s, ...content }] : [];
    });

    return (
        <div className="mx-auto grid w-full max-w-6xl gap-6">
            <h1 className="text-3xl font-semibold">{t("title")}</h1>
            <div className="grid items-start gap-6 md:grid-cols-[220px_1fr]">
                <nav aria-label={t("toc")} className="grid gap-2 text-sm text-muted-foreground md:sticky md:top-6">
                    <p className="font-semibold text-foreground">{t("toc")}</p>
                    {sections.map((s) => (
                        <a key={s.id} href={`#${s.id}`} className="hover:text-foreground">
                            {s.title}
                        </a>
                    ))}
                </nav>
                <div className="grid gap-6">
                    {sections.map((s) => (
                        <section key={s.id} id={s.id} className="scroll-mt-6 rounded-lg border bg-background p-6">
                            <h2 className="text-xl font-semibold">{s.title}</h2>
                            {"adminsOnly" in s && s.adminsOnly && (
                                <p className="mt-1 text-xs font-medium uppercase text-muted-foreground">{t("adminsOnly")}</p>
                            )}
                            <div className="mt-4 grid gap-3 text-sm leading-relaxed text-muted-foreground">
                                <ReactMarkdown remarkPlugins={[remarkCjkFriendly]} components={markdownComponents}>
                                    {s.body}
                                </ReactMarkdown>
                            </div>
                        </section>
                    ))}
                </div>
            </div>
        </div>
    );
}
