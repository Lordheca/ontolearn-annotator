import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ABOUT_SECTIONS } from "./sections";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("About");
    return { title: t("title") };
}

// F1-22: guided tour of the system for its users (experts and admins), not developers.
export default async function AboutPage() {
    const t = await getTranslations("About");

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
                        </section>
                    ))}
                </div>
            </div>
        </div>
    );
}
