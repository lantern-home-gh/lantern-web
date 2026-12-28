// index.ts: the meals module's public surface.

export { DEFAULT_MEAL_SLOTS, createMealSlot, listMealSlots, updateMealSlot } from "./slots";
export { createRecipe, deleteRecipe, getRecipe, listRecipes, updateRecipe } from "./recipes";
export { uploadRecipePhoto } from "./recipe-photos";
export { addRecipeCook, householdToday, recipeHistories, removeRecipeCook } from "./history";
export { NO_RATING, activeRatings, setOwnRating, summarizeRatings } from "./ratings";
export {
  importLimiter,
  importRecipeFromUrl,
  readRecipeWithAi,
  readingLimiter,
  type ImportOptions,
} from "./import";
export { checkImportedSave, keepImportRead, purgeImportReads } from "./import-reads";
export {
  SEND_IMPORT_REPORT_QUEUE,
  reportLimiter,
  sendHouseholdReport,
  sendImportReport,
  type ImportReportOptions,
  type SendImportReportJob,
} from "./import-reports";
export { RECIPE_INCLUDE, toRecipe, toRecipePhoto, toRecipeSummary } from "../db/recipes";
export {
  createMealEntry,
  deleteMealEntry,
  getMealWeek,
  nextUnplannedWeek,
  updateMealEntry,
  visibleEntryWhere,
} from "./plan";
export {
  applyTemplate,
  createTemplate,
  deleteTemplate,
  listTemplates,
  planCopies,
  repeatLastWeek,
  updateTemplate,
} from "./templates";
export { addMealsToGrocery } from "./to-grocery";
export { ideasLimiter, ideasPrompt, suggestMealIdeas, type IdeasDependencies } from "./ideas";
