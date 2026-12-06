import ProjectBreadcrumb from "@/app/_components/common/project-breadcrumb";
import RecentDataTable from "@/app/_components/data/recent-data-table";
import StatisticsHeader from "@/app/_components/statistics/statistics-header";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/app/_components/ui/breadcrumb";
import { fetchProject } from "@/services/projects";
import { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { fetchDashboardCategories } from "@/services/statistics";
import ClassDistributionCard from "@/app/_components/statistics/class-distribution-card";

type Props = {
  params: {
    slug: string;
  };
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const project = await fetchProject({ slug: params.slug });

  if (!project) {
    return {
      title: "Project not found",
    };
  }

  return {
    title: project.name,
    description: project.description,
  };
}

export default async function DashboardPage({ params }: Props) {
  const t = await getTranslations("Project.Header.dashboard");

  const project = await fetchProject({ slug: params.slug });
  if (!project) {
    notFound();
  }

  const categories = await fetchDashboardCategories(project.id);

  return (
    <>
      <div className="mx-auto grid w-full max-w-6xl gap-2">
        <h1 className="text-3xl font-semibold">{project.name}</h1>
      </div>

      <ProjectBreadcrumb project={project} />

      <div className="mx-auto grid w-full max-w-6xl gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatisticsHeader projectId={project.id} categories={categories} />
      </div>
      <div className="mx-auto grid w-full max-w-6xl gap-4 md:grid-cols-2">
        <ClassDistributionCard
          kind="current"
          className="col-span-1"
          distribution={categories.distribution}
          total={categories.withCurrent}
          missing={categories.withoutCurrent}
        />
        <ClassDistributionCard
          kind="ml"
          className="col-span-1"
          distribution={categories.mlDistribution}
          total={categories.coverage.classified}
          missing={categories.coverage.total - categories.coverage.classified}
          modelVersion={categories.modelVersion}
        />
      </div>
      <div className="mx-auto w-full max-w-6xl">
        <RecentDataTable projectId={project.id} />
      </div>
    </>
  );
}
