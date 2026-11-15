import WriteExercise from "@/components/WriteExercise";
import { getModule } from "@/lib/api";
import { getServerAuthToken } from "@/lib/server-auth";
import { getStudyHref, getStudyTerms, isStarredStudy, type StudySearchParams } from "@/lib/study-scope";
import { notFound, redirect } from "next/navigation";

interface WritePageProps {
  searchParams: Promise<StudySearchParams>;
  params: Promise<{
    id: string;
  }>;
}

export default async function WritePage({ params, searchParams }: WritePageProps) {
  const { id } = await params;
  const starredOnly = isStarredStudy(await searchParams);
  const token = await getServerAuthToken();

  if (!token) {
    redirect(`/login?redirect=${encodeURIComponent(getStudyHref(id, starredOnly, "write"))}`);
  }

  const module = await getModule(id, { token });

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
