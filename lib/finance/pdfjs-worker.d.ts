// pdf.js ships no types for its worker module; Finance only hands it to pdf.js (see import-ops.ts).
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
