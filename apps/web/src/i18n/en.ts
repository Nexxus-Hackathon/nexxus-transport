import type { Texts } from "./pt";

export const en: Texts = {
  appName: "Hackathon App",
  tagline: "[FILL IN: what the project does, in one sentence]",
  modeMock: "Example data",
  modeHttp: "API",
  healthDown: "API is down",
  storeMemory: "in-memory data",
  storePostgres: "PostgreSQL",

  itemsTitle: "Items",
  itemsEmpty: "No items yet. Create the first one above.",
  itemsError: "Could not load the items.",
  retry: "Try again",
  loading: "Loading",
  newTitle: "Title",
  newDescription: "Description (optional)",
  add: "Add",
  adding: "Adding",
  markDone: "Mark as done",
  markOpen: "Reopen",
  statusDone: "Done",
  statusOpen: "Open",
  openCount: (open, total) => `${open} of ${total} open`,
};
