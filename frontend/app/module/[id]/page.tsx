import { getModuleForPage } from "@/lib/server-modules";
import Link from "next/link";
import { notFound } from "next/navigation";
import ModuleActions from "@/components/ModuleActions";
import ModuleShareButton from "@/components/ModuleShareButton";
import ModuleTermList from "@/components/ModuleTermList";
import { getStudyHref, isStarredStudy, type StudySearchParams } from "@/lib/study-scope";

interface ModulePageProps {
  searchParams: Promise<StudySearchParams>;
  params: Promise<{
    id: string;
  }>;
}

export default async function ModulePage({ params, searchParams }: ModulePageProps) {
  const { id } = await params;
  const starredOnly = isStarredStudy(await searchParams);
  const module = await getModuleForPage(id, getStudyHref(id, starredOnly));

  if (!module) {
    notFound();
  }

  return (
    <div className="page-container px-4 py-6 sm:px-6 sm:py-8">
      <div className="max-w-5xl mx-auto">
        {/* Хедер модуля */}
        <div className="mb-7 sm:mb-8">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="mb-2 break-words text-2xl font-bold text-[var(--app-text-strong)] sm:text-3xl">{module.title}</h1>
              <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-content">
                <span className="font-bold text-[var(--app-text-strong)]">{module.termCount} терминов</span>
                <span>•</span>
                <div className="flex min-w-0 items-center gap-1">
                  <div className="avatar placeholder w-5 h-5 rounded-full bg-warning text-warning-content flex items-center justify-center text-xs font-bold">
                    {module.author[0].toUpperCase()}
                  </div>
                  <span className="min-w-0 break-words font-medium hover:underline cursor-pointer">{module.author}</span>
                </div>
              </div>
            </div>
            
            {/* Кнопки действий */}
            <div className="flex shrink-0 gap-2 self-end sm:self-auto">
              <ModuleShareButton title={module.title} terms={module.terms ?? []} />
              <ModuleActions moduleId={module.id} terms={module.terms ?? []} />
            </div>
          </div>
          
          {/* Описание (если есть) */}
          {module.description && (
            <p className="text-neutral-content mb-6 break-words">{module.description}</p>
          )}

        </div>

        {/* Список карточек */}
        <div className="space-y-3">
          <ModuleTermList key={module.id} moduleId={module.id} initialTerms={module.terms ?? []} />

          {/* Кнопка добавить термин (внизу, опционально, как в Quizlet) */}
          <div className="py-6 text-center">
             <Link href={`/module/${module.id}/edit`} className="btn btn-lg w-full min-w-0 border-none bg-base-200 font-bold text-[var(--app-text-strong)] hover:bg-base-300 sm:w-auto sm:min-w-[250px]">
                Добавить или удалить термины
             </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
