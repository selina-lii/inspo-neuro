// What a view shows, loaded: each session's data, its CCG traces and link values in *segments*, and an extend unit.
import { useEffect } from "react";
import { ensureSegLinks, loadSession } from "../sessionActions";
import { holdTraces, loadExtend, type Res } from "../io/traces";
import { useStore } from "./useStore";

export function useSessions(sessions: string[], segments: string[] = [], o: { traces?: Res[]; extend?: string } = {}): void {
  const loaded = useStore().data;
  const key = [...new Set(sessions)].filter(Boolean).join();
  const ready = key.split(",").filter((x) => loaded[x]).join();
  useEffect(() => {
    const blocks: [string, string, Res][] = [];
    for (const session of key ? key.split(",") : []) {
      void loadSession(session);
      if (!loaded[session]) continue;
      // a session asks only for segments it has: NSD and SD sessions differ
      for (const seg of segments.filter((x) => x === "all" || loaded[session]!.segments.some((d) => d.name === x))) {
        ensureSegLinks(session, seg);
        for (const res of o.traces ?? []) blocks.push([session, seg, res]);
      }
      if (o.extend) void loadExtend(session, o.extend);
    }
    return holdTraces(blocks);
  }, [key, ready, segments.join(), o.traces?.join(), o.extend]);
}
