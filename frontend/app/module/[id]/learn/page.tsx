import { notFound, redirect } from "next/navigation";

import LearnExercise from "@/components/LearnExercise";
import { getModule } from "@/lib/api";
import { getServerAuthToken } from "@/lib/server-auth";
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
  const token = await getServerAuthToken();

  if (!token) {
    redirect(`/login?redirect=${encodeURIComponent(getStudyHref(id, starredOnly, "learn"))}`);
  }

  const module = await getModule(id, { token });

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
