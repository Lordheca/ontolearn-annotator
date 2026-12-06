// Order and anchor ids of the About page sections (F1-22).
// Ids are stable: other pages and people may link to /about#<id>. Never translate them.
// `key` is the message key under About.sections; `adminsOnly` adds the "Admins only" tag.
export const ABOUT_SECTIONS = [
  { id: "intro", key: "intro" },
  { id: "sign-in", key: "signIn" },
  { id: "roles", key: "roles" },
  { id: "project-setup", key: "projectSetup", adminsOnly: true },
  { id: "upload", key: "upload" },
  { id: "data", key: "data" },
  { id: "ml-suggestions", key: "mlSuggestions" },
  { id: "annotator", key: "annotator" },
  { id: "quality-voting", key: "qualityVoting" },
  { id: "annotations", key: "annotations" },
  { id: "history", key: "history" },
  { id: "dashboard", key: "dashboard" },
  { id: "glossary", key: "glossary" },
  { id: "contact", key: "contact" },
] as const;
