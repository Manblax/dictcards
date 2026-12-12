import InfiniteModuleList from "@/components/InfiniteModuleList";
import { getModulesForPage } from "@/lib/server-modules";
import { getServerAuthToken } from "@/lib/server-auth";
import { redirect } from "next/navigation";

export default async function LibraryPage() {
  const token = await getServerAuthToken();
  
  if (!token) {
    redirect("/login?redirect=/library");
  }

  const initialModules = await getModulesForPage(token, "/library", 20);

  return (
    <div className="page-container max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Табы */}
      <div className="tabs mb-6 sm:mb-8">
        <button
          className="tab tab-lg pb-4 text-base font-semibold tab-active border-b-2 border-primary text-[var(--app-text-strong)]"
        >
          Модули
        </button>
      </div>

      {/* Контент */}
      {initialModules === null ? (
        <p role="alert" className="text-error">Не удалось загрузить модули. Попробуйте ещё раз.</p>
      ) : (
        <InfiniteModuleList initialModules={initialModules} />
      )}
    </div>
  );
}
