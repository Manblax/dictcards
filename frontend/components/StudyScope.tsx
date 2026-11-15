"use client";

import Link from "next/link";
import { createContext, useContext } from "react";
import type { ComponentProps, ReactNode } from "react";
import { getStudyHref } from "@/lib/study-scope";

const StarredStudyContext = createContext(false);

export default function StudyScope({ moduleId, moduleTitle, starredOnly, termCount, children }: {
  moduleId: string;
  moduleTitle: string;
  starredOnly: boolean;
  termCount: number;
  children: ReactNode;
}) {
  if (starredOnly && termCount === 0) {
    return (
      <div className="mobile-study-page page-container px-4 py-8 sm:px-6">
        <section className="mx-auto max-w-2xl rounded-2xl border border-[var(--app-border)] bg-[var(--app-panel)] p-6 text-center sm:p-10">
          <span aria-hidden="true" className="text-4xl text-warning">☆</span>
          <h1 className="mt-5 text-3xl font-bold text-[var(--app-text-strong)]">Нет избранных терминов</h1>
          <p className="mt-3 text-[var(--app-text-muted)]">Отметьте звёздочкой термины в модуле «{moduleTitle}», чтобы заниматься только ими.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href={getStudyHref(moduleId)} className="btn btn-primary">Выбрать термины</Link>
            <Link href={getStudyHref(moduleId, true)} className="btn btn-ghost">Вернуться к модулю</Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <StarredStudyContext.Provider value={starredOnly}>
      {starredOnly && <p className="mx-auto max-w-7xl px-4 pt-4 text-sm font-semibold text-warning sm:px-6">★ Только избранные</p>}
      {children}
    </StarredStudyContext.Provider>
  );
}

export function StudyModuleLink({ moduleId, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { moduleId: string }) {
  const starredOnly = useContext(StarredStudyContext);
  return <Link {...props} href={getStudyHref(moduleId, starredOnly)} />;
}
