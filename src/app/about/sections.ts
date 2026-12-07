// Order and anchor ids of the About page sections (F1-22).
// The text of each section is in content/about/<lang>.md, under "## Title {#id}".
// Ids are stable: other pages and people may link to /about#<id>. Never translate them.
// `adminsOnly` adds the "Admins only" tag.
export const ABOUT_SECTIONS = [
  { id: "intro" },
  { id: "sign-in" },
  { id: "roles" },
  { id: "project-setup", adminsOnly: true },
  { id: "upload" },
  { id: "data" },
  { id: "ml-suggestions" },
  { id: "annotator" },
  { id: "quality-voting" },
  { id: "annotations" },
  { id: "history" },
  { id: "dashboard" },
  { id: "glossary" },
  { id: "contact" },
] as const;
