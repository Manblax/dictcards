import { notFound, redirect } from "next/navigation";

import CardExercise from "@/components/CardExercise";
import { getModule } from "@/lib/api";
import { getServerAuthToken } from "@/lib/server-auth";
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
  const token = await getServerAuthToken();

  if (!token) {
    redirect(`/login?redirect=${encodeURIComponent(getStudyHref(id, starredOnly, "card"))}`);
  }

  const module = await getModule(id, { token });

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
