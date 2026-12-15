import { PageHeader } from "@/components/layout/page-header";
import { ptBR } from "@/modules/messages/pt-BR";
import { PrCarePanel } from "@/modules/pr-care/components/pr-care-panel";

export default function PrCareRoutePage() {
  return (
    <div className="app-shell">
      <PageHeader title={ptBR.prCare.title} description={ptBR.prCare.description} />
      <PrCarePanel />
    </div>
  );
}
