import { PageHeader } from "@/components/layout/page-header";
import { ptBR } from "@/modules/messages/pt-BR";
import { ProcessMapPage } from "@/modules/process-map/components/process-map-page";

export default function ProcessesRoutePage() {
  return (
    <div className="app-shell">
      <PageHeader title={ptBR.processMap.pageTitle} description={ptBR.processMap.pageHelp} />
      <ProcessMapPage />
    </div>
  );
}
