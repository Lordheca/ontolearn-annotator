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

    // The current model (F1-22 removed the expert/model agreement): its test accuracy and,
    // while classification is incomplete, how many images it has classified.
    const { classified, total } = categories.coverage;
    const modelValue = categories.testAccuracy !== null
        ? t('modelValue', { value: (categories.testAccuracy * 100).toFixed(1) })
        : t('modelNone');
    const modelDetail = !categories.modelVersion
        ? undefined
        : classified < total
            ? t('coverage', { version: categories.modelVersion, classified, total })
            : categories.modelVersion;

    return (
        <>
            <HeaderCard
                title={t('model')}
                value={modelValue}
                change={modelDetail}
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