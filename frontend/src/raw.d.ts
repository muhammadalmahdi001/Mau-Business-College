// Lets tests read a source file as text with `import x from "./file?raw"` (Vite feature).
declare module "*?raw" {
  const text: string;
  export default text;
}
