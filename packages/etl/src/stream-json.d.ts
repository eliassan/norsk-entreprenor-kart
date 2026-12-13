declare module 'stream-json' {
  import type { Transform, TransformOptions } from 'node:stream';

  export interface ParserOptions extends TransformOptions {
    jsonStreaming?: boolean;
    packKeys?: boolean;
    packStrings?: boolean;
    packNumbers?: boolean;
    streamKeys?: boolean;
    streamStrings?: boolean;
    streamNumbers?: boolean;
  }

  export interface Token {
    name: string;
    value?: unknown;
  }

  export function parser(options?: ParserOptions): Transform;
  const make: ((options?: ParserOptions) => Transform) & {
    parser: (options?: ParserOptions) => Transform;
    Parser: new (options?: ParserOptions) => Transform;
  };
  export default make;
}

declare module 'stream-json/streamers/StreamArray.js' {
  import type { Transform, TransformOptions } from 'node:stream';

  export interface StreamArrayItem<T = unknown> {
    key: number;
    value: T;
  }

  export interface StreamArrayOptions extends TransformOptions {
    objectFilter?: (assembler: unknown) => boolean;
    includeUndecided?: boolean;
  }

  export class StreamArray extends Transform {
    static make(options?: StreamArrayOptions): StreamArray;
    static streamArray(options?: StreamArrayOptions): StreamArray;
    static withParser(options?: StreamArrayOptions): Transform;
    constructor(options?: StreamArrayOptions);
  }

  export default StreamArray;
}
