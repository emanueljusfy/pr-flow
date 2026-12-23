/**
 * Kept apart from `errors.ts` (which imports `@google/genai`) so client components can link
 * to the spend page without pulling the Gemini SDK into the browser bundle.
 */
export const GEMINI_RATE_LIMIT_LINK = "https://ai.studio/spend";
