import HeaderCard from "@/app/_components/projects/header-card";
import { fetchHeaderStatistics } from "@/services/statistics";
import { Database, Tags, Target, Users } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { DashboardCategories } from "@/services/statistics";

export type Props = {
    projectId: string;
    categories: DashboardCategories;
}

export default async function StatisticsHeader({ projectId, categories }: Props) {
    const t = await getTranslations("Project.Statistics")
    const statistics = await fetchHeaderStatistics(projectId);

    const { agree, compared } = categories.agreement;
    const agreementValue = compared > 0
        ? t('agreementValue', { value: ((agree / compared) * 100).toFixed(1) })
        : t('agreementNone');
    const { classified, total } = categories.coverage;
    const agreementDetails = [
        compared > 0 ? t('agreementDetail', { agree, compared }) : null,
        categories.modelVersion && categories.testAccuracy !== null
            ? t('testAccuracy', { version: categories.modelVersion, value: (categories.testAccuracy * 100).toFixed(1) })
            : null,
        categories.modelVersion && classified < total
            ? t('coverage', { version: categories.modelVersion, classified, total })
            : null,
        ].filter(Boolean).join(" · ");

    return (
        <>
            <HeaderCard
                title={t('agreement')}
                value={agreementValue}
                change={agreementDetails || undefined}
                icon={<Target className="h-4 w-4 text-muted-foreground" />}
            />
            <HeaderCard
                title={t('data')}
                value={t('dataValue', { value: statistics.data.value })}
                icon={<Database className="h-4 w-4 text-muted-foreground" />}
            />
            <HeaderCard
                title={t('annotatedData')}
                value={t('annotatedDataValue', {value: statistics.annotatedData.value})}
                icon={<Tags className="h-4 w-4 text-muted-foreground" />}
            />
            <HeaderCard
                title={t('users')}
                value={t('usersValue', { value: statistics.users.value })}
                icon={<Users className="h-4 w-4 text-muted-foreground" />}
            />
        </>
    )
}