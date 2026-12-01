export interface SearchJob {
  text: string;
  query: string;
  regex: boolean;
  caseSensitive: boolean;
}
export interface SearchResult {
  matches: Uint32Array;
  error?: string;
  emptyMatches: boolean;
}

self.onmessage = ({ data }: MessageEvent<SearchJob>) => {
  const offsets: number[] = [];
  let emptyMatches = false,
    error: string | undefined;
  try {
    const pattern = data.regex ? data.query : data.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(pattern, data.caseSensitive ? "gmu" : "gimu");
    for (const match of data.text.matchAll(re)) {
      if (match[0].length) offsets.push(match.index, match.index + match[0].length);
      else emptyMatches = true;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const matches = Uint32Array.from(offsets);
  const result: SearchResult = { matches, error, emptyMatches };
  self.postMessage(result, { transfer: [matches.buffer] });
};
