import { notFound } from "next/navigation";

import CardExercise from "@/components/CardExercise";
import { getModuleForPage } from "@/lib/server-modules";
import { getStudyHref, getStudyTerms, isStarredStudy, type StudySearchParams } from "@/lib/study-scope";

interface CardPageProps {
  searchParams: Promise<StudySearchParams>;
  params: Promise<{
    id: string;
  }>;
}

export default async function CardPage({ params, searchParams }: CardPageProps) {
  const { id } = await params;
  const starredOnly = isStarredStudy(await searchParams);
  const module = await getModuleForPage(id, getStudyHref(id, starredOnly, "card"));

  if (!module) {
    notFound();
  }

  return (
    <CardExercise
      moduleId={module.id}
      moduleTitle={module.title}
      starredOnly={starredOnly}
      terms={getStudyTerms(module.terms ?? [], starredOnly)}
    />
  );
}
