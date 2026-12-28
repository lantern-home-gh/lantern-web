// index.ts: the AI module's public surface: the household's provider, whether AI is on, the client AI features use,
// extraction, imports, and applying them.

export {
  getAiProvider,
  getAiStatus,
  removeAiProvider,
  requireLlmClient,
  saveAiProvider,
  storedLlmClient,
  type AiDependencies,
} from "./provider";
export {
  extractionPrompt,
  extractProposals,
  proposalsFrom,
  type ExtractionContext,
} from "./extract";
export {
  createEmailImport,
  getAiImport,
  listAiImports,
  queueAiImport,
  RUN_AI_IMPORT_QUEUE,
  runAiImport,
  startAiImport,
  startFileImport,
  type ImportDependencies,
  type RunAiImportJob,
  type RunDependencies,
} from "./imports";
export { applyAiImport, proposalId } from "./apply";
export { IMPORT_FILE_LIMIT, importFilePath } from "./files";
