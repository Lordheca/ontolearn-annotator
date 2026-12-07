// .md files are bundled as plain text (next.config.mjs, F1-22).
declare module "*.md" {
    const content: string;
    export default content;
}
