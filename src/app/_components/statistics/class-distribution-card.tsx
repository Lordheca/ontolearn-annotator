"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/app/_components/ui/card";
import { ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/app/_components/ui/chart";
import { useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

type Props = {
    distribution: { code: string | null; name: string; count: number }[];
    withExpert: number;
    withoutExpert: number;
};

/** Images per expert category, in legend order. One bar per class; the code labels the axis. */
export default function ClassDistributionCard({ distribution, withExpert, withoutExpert }: Props) {
    const t = useTranslations("Project.Statistics");
    const data = distribution.map((c) => ({ label: c.code ?? c.name, name: c.name, count: c.count }));
    const config = { count: { label: t("images"), color: "hsl(var(--chart-1))" } } satisfies ChartConfig;

    return (
        <Card className="col-span-4">
            <CardHeader>
                <CardTitle>{t("distributionTitle")}</CardTitle>
                <CardDescription>{t("distributionDescription", { total: withExpert, withoutExpert })}</CardDescription>
            </CardHeader>
            <CardContent className="pl-2">
                {withExpert === 0 ? (
                    <p className="text-center mt-16">{t("distributionEmpty")}</p>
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
                                        labelFormatter={(_, payload) => {
                                            const row = payload?.[0]?.payload;
                                            return row ? `${row.label} ${row.name}` : "";
                                        }}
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