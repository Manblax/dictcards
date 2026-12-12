import SpellExercise from "@/components/SpellExercise";
import { getModuleForPage } from "@/lib/server-modules";
import { getStudyHref, getStudyTerms, isStarredStudy, type StudySearchParams } from "@/lib/study-scope";
import { notFound } from "next/navigation";

interface SpellPageProps {
  searchParams: Promise<StudySearchParams>;
  params: Promise<{
    id: string;
  }>;
}

export default async function SpellPage({ params, searchParams }: SpellPageProps) {
  const { id } = await params;
  const starredOnly = isStarredStudy(await searchParams);
  const module = await getModuleForPage(id, getStudyHref(id, starredOnly, "spell"));

  if (!module) {
    notFound();
  }

  return (
    <SpellExercise
      moduleId={module.id}
      moduleTitle={module.title}
      starredOnly={starredOnly}
      terms={getStudyTerms(module.terms ?? [], starredOnly)}
    />
  );
}
