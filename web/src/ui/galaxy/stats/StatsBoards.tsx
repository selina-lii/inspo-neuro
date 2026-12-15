// Every open test's result board, in the network's 3D space.
import { useEffect, useRef } from "react";
import type { Vec3 } from "../../../core/stats";
import { noteScene } from "../../../statsActions";
import { useStore } from "../../useStore";
import { ResultBoard } from "./ResultBoard";

export function StatsBoards({ center, extent, height, dark, onAdded }: { center: Vec3; extent: number; height: number; dark: boolean; onAdded(board: string): void }) {
  const s = useStore();
  const { boards, tests, values, pick, active } = s.stats;
  useEffect(() => noteScene(center, extent, height), [center, extent, height]);
  const count = useRef(boards.length);
  // a new board opens beside the network: bring it into view, and only it, however far anything else lies
  useEffect(() => {
    const added = boards[boards.length - 1];
    if (boards.length > count.current && added) window.setTimeout(() => onAdded(added.id), 100);
    count.current = boards.length;
  }, [boards.length]);
  return (
    <>
      {boards.map((b) => {
        const test = tests.find((t) => t.id === b.id);
        return test?.results.length ? <ResultBoard key={b.id} board={b} test={test} values={values} pick={pick} dark={dark} active={active === b.id} objectScale={s.objectScale} playRow={s.playback?.board === b.id ? s.playback.row : null} /> : null;
      })}
    </>
  );
}
