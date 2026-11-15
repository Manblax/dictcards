import { notFound, redirect } from "next/navigation";

import TestExercise from "@/components/TestExercise";
import { getModule } from "@/lib/api";
import { getServerAuthToken } from "@/lib/server-auth";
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
  const token = await getServerAuthToken();

  if (!token) {
    redirect(`/login?redirect=${encodeURIComponent(getStudyHref(id, starredOnly, "test"))}`);
  }

  const module = await getModule(id, { token });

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
