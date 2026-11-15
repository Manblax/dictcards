import { getModule } from "@/lib/api";
import { getServerAuthToken } from "@/lib/server-auth";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ModuleActions from "@/components/ModuleActions";
import ModuleTermList from "@/components/ModuleTermList";
import ModuleStudyModes from "@/components/ModuleStudyModes";

interface ModulePageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function ModulePage({ params }: ModulePageProps) {
  const { id } = await params;
  const token = await getServerAuthToken();

  if (!token) {
    redirect(`/login?redirect=/module/${id}`);
  }

  const module = await getModule(id, { token });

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
              <button className="btn btn-square btn-ghost text-neutral-content" title="Поделиться">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                </svg>
              </button>
              <ModuleActions moduleId={module.id} terms={module.terms ?? []} />
            </div>
          </div>
          
          {/* Описание (если есть) */}
          {module.description && (
            <p className="text-neutral-content mb-6 break-words">{module.description}</p>
          )}

          {/* Кнопки режимов обучения */}
          <ModuleStudyModes moduleId={module.id} />
        </div>

        {/* Заголовок списка */}
        <h2 className="mb-4 text-lg font-bold text-[var(--app-text-strong)] sm:text-xl">Термины в этом модуле ({module.terms?.length || 0})</h2>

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
