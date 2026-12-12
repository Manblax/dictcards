import ModuleForm from "@/components/ModuleForm";
import { getModuleForPage } from "@/lib/server-modules";

interface EditPageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function EditPage({ params }: EditPageProps) {
  const { id } = await params;
  const module = await getModuleForPage(id, `/module/${id}/edit`);

  if (!module) {
    return (
      <div className="page-container px-4 py-6 text-center text-error sm:px-6 sm:py-8">
        Модуль не найден
      </div>
    );
  }

  return (
    <div className="page-container px-4 py-4 sm:px-6 sm:py-8">
      <ModuleForm mode="edit" initialData={module} />
    </div>
  );
}
