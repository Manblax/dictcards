import { notFound } from "next/navigation";

import LearnExercise from "@/components/LearnExercise";
import { getModuleForPage } from "@/lib/server-modules";
import { getStudyHref, getStudyTerms, isStarredStudy, type StudySearchParams } from "@/lib/study-scope";

interface LearnPageProps {
  searchParams: Promise<StudySearchParams>;
  params: Promise<{
    id: string;
  }>;
}

export default async function LearnPage({ params, searchParams }: LearnPageProps) {
  const { id } = await params;
  const starredOnly = isStarredStudy(await searchParams);
  const module = await getModuleForPage(id, getStudyHref(id, starredOnly, "learn"));

  if (!module) {
    notFound();
  }

  return (
    <LearnExercise
      moduleId={module.id}
      moduleTitle={module.title}
      starredOnly={starredOnly}
      terms={getStudyTerms(module.terms ?? [], starredOnly)}
    />
  );
}
