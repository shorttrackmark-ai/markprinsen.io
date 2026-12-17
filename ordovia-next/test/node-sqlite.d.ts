declare module 'node:sqlite' {
  export class DatabaseSync { constructor(path: string); exec(sql: string): void; prepare(sql: string): { all(...b: unknown[]): unknown[]; get(...b: unknown[]): unknown; run(...b: unknown[]): { changes: number | bigint } } }
}
