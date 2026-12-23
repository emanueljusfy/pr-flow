import { useHydrated } from "@/hooks/use-hydrated";
import type { PrSlackShareInfo } from "@/modules/prs/lib/domain";
import { PrCardSlackIcon } from "@/modules/prs/components/pr-card-slack-icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface Props {
  slackShare: PrSlackShareInfo;
}

function formatSlackSharedAt(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  });
}

export function PrCardSlackSharedBadge({ slackShare }: Props) {
  // The date uses the browser timezone/locale, so it is only added after hydration.
  const hydrated = useHydrated();
  const label = hydrated
    ? `Enviada ao Slack (#${slackShare.channel}) em ${formatSlackSharedAt(slackShare.sharedAt)}`
    : `Enviada ao Slack (#${slackShare.channel})`;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span aria-label={label} className="pr-alert-icon pr-slack-shared-icon" role="img">
            <PrCardSlackIcon className="impediment-icon-svg" />
          </span>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
