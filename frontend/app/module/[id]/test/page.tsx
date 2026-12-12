import { notFound } from "next/navigation";

import TestExercise from "@/components/TestExercise";
import { getModuleForPage } from "@/lib/server-modules";
import { getStudyHref, getStudyTerms, isStarredStudy, type StudySearchParams } from "@/lib/study-scope";

interface TestPageProps {
  searchParams: Promise<StudySearchParams>;
  params: Promise<{
    id: string;
  }>;
}

export default async function TestPage({ params, searchParams }: TestPageProps) {
  const { id } = await params;
  const starredOnly = isStarredStudy(await searchParams);
  const module = await getModuleForPage(id, getStudyHref(id, starredOnly, "test"));

  if (!module) {
    notFound();
  }

  return (
    <TestExercise
      moduleId={module.id}
      moduleTitle={module.title}
      starredOnly={starredOnly}
      terms={getStudyTerms(module.terms ?? [], starredOnly)}
    />
  );
}
