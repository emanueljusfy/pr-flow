import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ptBR } from "@/modules/messages/pt-BR";
import { WhiteboardPage } from "@/modules/whiteboard/components/whiteboard-page";

export default function WhiteboardRoutePage() {
  return (
    <div className="app-shell flex min-h-0 flex-1 flex-col">
      <PageHeader title={ptBR.whiteboard.pageTitle} description={ptBR.whiteboard.pageHelp} />
      <Suspense
        fallback={<Skeleton aria-hidden className="min-h-[480px] flex-1 rounded-[10px]" />}
      >
        <WhiteboardPage />
      </Suspense>
    </div>
  );
}
