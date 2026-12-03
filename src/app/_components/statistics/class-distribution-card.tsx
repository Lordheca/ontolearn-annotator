"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/app/_components/ui/card";
import { ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/app/_components/ui/chart";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { useLocale, useTranslations } from "next-intl";
import { classLabel, classLabelWithCode } from "@/lib/class-label";

type Props = {
    /** current: images per current category (F1-22); ml: images per top-1 class of the current model. */
    kind: "current" | "ml";
    distribution: { code: string | null; name: string; translations?: unknown; count: number }[];
    /** Images counted in the chart. */
    total: number;
    /** Images left out: without a current category, or not classified yet. */
    missing: number;
    modelVersion?: string | null;
    /** Grid width of the card; defaults to col-span-4. */
    className?: string;
};

/** Images per category, in legend order. One bar per class; the code labels the axis. */
export default function ClassDistributionCard({ kind, distribution, total, missing, modelVersion, className }: Props) {
    const t = useTranslations("Project.Statistics");
    const locale = useLocale();
    const data = distribution.map((c) => ({
        label: c.code ?? classLabel(c, locale),
        full: classLabelWithCode(c, locale),
        count: c.count,
    }));
    const ml = kind === "ml";
    const config = {
        count: { label: t("images"), color: ml ? "hsl(var(--chart-2))" : "hsl(var(--chart-1))" },
    } satisfies ChartConfig;

    return (
        <Card className={className ?? "col-span-4"}>
            <CardHeader>
                <CardTitle>{ml ? t("mlDistributionTitle") : t("distributionTitle")}</CardTitle>
                <CardDescription>
                    {ml
                        ? t("mlDistributionDescription", { total, unclassified: missing, version: modelVersion ?? "" })
                        : t("distributionDescription", { total, withoutCurrent: missing })}
                </CardDescription>
            </CardHeader>
            <CardContent className="pl-2">
                {total === 0 ? (
                    <p className="text-center mt-16">{ml ? t("mlDistributionEmpty") : t("distributionEmpty")}</p>
                ) : (
                    <ChartContainer config={config} className="aspect-auto w-full" style={{ height: Math.max(240, data.length * 22) }}>
                        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24 }}>
                            <CartesianGrid horizontal={false} />
                            <YAxis dataKey="label" type="category" tickLine={false} axisLine={false} width={48} interval={0} />
                            <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} />
                            <ChartTooltip
                                cursor={false}
                                content={
                                    <ChartTooltipContent
                                        labelFormatter={(_, payload) => payload?.[0]?.payload?.full ?? ""}
                                    />
                                }
                            />
                            <Bar dataKey="count" fill="var(--color-count)" radius={3} />
                        </BarChart>
                    </ChartContainer>
                )}
            </CardContent>
        </Card>
    );
}
