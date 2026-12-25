/** `import Main from "./Main.sts"` (plugin `stagescript/vite`): a document class compilada. */
declare module "*.sts" {
  const DocumentClass: new (...args: any[]) => any;
  export default DocumentClass;
}
