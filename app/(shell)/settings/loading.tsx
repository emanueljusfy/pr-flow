import { RouteLoadingShell } from "@/components/layout/page-skeleton";
import { ptBR } from "@/modules/messages/pt-BR";

// The settings layout already renders the page header and the tabs.
export default function SettingsLoading() {
  return <RouteLoadingShell label={ptBR.loadingStates.settings} withHeader={false} />;
}
