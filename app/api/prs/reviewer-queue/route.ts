import { jsonWithEtag } from "@/modules/prs/lib/pr-api-etag";
import { getReviewerQueueFromCache } from "@/modules/prs/lib/pr-read-service";
import { prErrorResponse } from "@/modules/prs/lib/pr-route-errors";

export async function GET(request: Request) {
  try {
    const result = await getReviewerQueueFromCache();
    return jsonWithEtag(request, result);
  } catch (error) {
    return prErrorResponse(error, "Nao foi possivel carregar a fila de revisão.");
  }
}
