import { PageHeader } from "@/components/layout/page-header";
import { ptBR } from "@/modules/messages/pt-BR";
import { PrCareAgentFlow } from "@/modules/pr-care/components/pr-care-agent-flow";
import { PrCarePanel } from "@/modules/pr-care/components/pr-care-panel";

export default function PrCareRoutePage() {
  return (
    <div className="app-shell flex flex-col gap-4">
      <PageHeader title={ptBR.prCare.title} description={ptBR.prCare.description} />
      <PrCareAgentFlow />
      <PrCarePanel />
    </div>
  );
}
