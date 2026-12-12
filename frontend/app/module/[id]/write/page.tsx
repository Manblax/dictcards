import WriteExercise from "@/components/WriteExercise";
import { getModuleForPage } from "@/lib/server-modules";
import { getStudyHref, getStudyTerms, isStarredStudy, type StudySearchParams } from "@/lib/study-scope";
import { notFound } from "next/navigation";

interface WritePageProps {
  searchParams: Promise<StudySearchParams>;
  params: Promise<{
    id: string;
  }>;
}

export default async function WritePage({ params, searchParams }: WritePageProps) {
  const { id } = await params;
  const starredOnly = isStarredStudy(await searchParams);
  const module = await getModuleForPage(id, getStudyHref(id, starredOnly, "write"));

  if (!module) {
    notFound();
  }

  return (
    <WriteExercise
      moduleId={module.id}
      moduleTitle={module.title}
      starredOnly={starredOnly}
      terms={getStudyTerms(module.terms ?? [], starredOnly)}
    />
  );
}
