// 测试里只用到 readFileSync，不为此引入整套 @types/node
declare module 'node:fs' {
  export function readFileSync(path: URL | string, encoding: 'utf8'): string;
}
