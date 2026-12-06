import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getMessages, getTranslations } from "next-intl/server";
import { ABOUT_SECTIONS } from "./sections";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("About");
    return { title: t("title") };
}

// Tags allowed in About.body texts (rich text in the message files).
const richTags = {
    p: (c: ReactNode) => <p>{c}</p>,
    b: (c: ReactNode) => <strong className="font-semibold text-foreground">{c}</strong>,
    ol: (c: ReactNode) => <ol className="list-decimal space-y-1 pl-6">{c}</ol>,
    ul: (c: ReactNode) => <ul className="list-disc space-y-1 pl-6">{c}</ul>,
    li: (c: ReactNode) => <li>{c}</li>,
    code: (c: ReactNode) => <code className="rounded bg-muted px-1 font-mono text-xs">{c}</code>,
    pre: (c: ReactNode) => <pre className="overflow-x-auto rounded bg-muted p-3 font-mono text-xs">{c}</pre>,
};

// F1-22: guided tour of the system for its users (experts and admins), not developers.
export default async function AboutPage() {
    const t = await getTranslations("About");
    const messages = (await getMessages()) as { About?: { body?: Record<string, string> } };
    const bodies = messages.About?.body ?? {};
    const contact = t("contactName");

    return (
        <div className="mx-auto grid w-full max-w-6xl gap-6">
            <div className="grid gap-2">
                <h1 className="text-3xl font-semibold">{t("title")}</h1>
                <p className="text-muted-foreground">{t("description")}</p>
            </div>
            <div className="grid items-start gap-6 md:grid-cols-[220px_1fr]">
                <nav aria-label={t("toc")} className="grid gap-2 text-sm text-muted-foreground md:sticky md:top-6">
                    <p className="font-semibold text-foreground">{t("toc")}</p>
                    {ABOUT_SECTIONS.map((s) => (
                        <a key={s.id} href={`#${s.id}`} className="hover:text-foreground">
                            {t(`sections.${s.key}`)}
                        </a>
                    ))}
                </nav>
                <div className="grid gap-6">
                    {ABOUT_SECTIONS.map((s) => (
                        <section key={s.id} id={s.id} className="scroll-mt-6 rounded-lg border bg-background p-6">
                            <h2 className="text-xl font-semibold">{t(`sections.${s.key}`)}</h2>
                            {"adminsOnly" in s && s.adminsOnly && (
                                <p className="mt-1 text-xs font-medium uppercase text-muted-foreground">{t("adminsOnly")}</p>
                            )}
                            {s.key in bodies && (
                                <div className="mt-4 grid gap-3 text-sm leading-relaxed text-muted-foreground">
                                    {t.rich(`body.${s.key}` as Parameters<typeof t.rich>[0], { ...richTags, contact })}
                                </div>
                            )}
                        </section>
                    ))}
                </div>
            </div>
        </div>
    );
}
