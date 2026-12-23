import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { JournalPage } from "@/modules/journal/components/journal-page";
import { JournalPageSkeleton } from "@/modules/journal/components/journal-page-skeleton";

export default function JournalRoutePage() {
  return (
    <div className="app-shell">
      <PageHeader
        title="Journal"
        description="Anotações pessoais por Notebook day — uma Note por dia, em Markdown, sem vínculo com Tasks ou PRs."
      />
      <Suspense fallback={<JournalPageSkeleton />}>
        <JournalPage />
      </Suspense>
    </div>
  );
}
