import { PageHeader } from "@/components/layout/page-header";
import { ptBR } from "@/modules/messages/pt-BR";
import { KanbanPage } from "@/modules/kanban/components/kanban-page";

export default function KanbanRoutePage() {
  return (
    <div className="app-shell flex min-h-0 flex-1 flex-col">
      <PageHeader title={ptBR.kanban.pageTitle} description={ptBR.kanban.pageHelp} />
      <KanbanPage />
    </div>
  );
}
