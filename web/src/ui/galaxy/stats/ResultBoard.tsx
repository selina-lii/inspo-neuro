// One test's result as a board in the 3D space: drag its title bar to place it, flip it between resolutions, snap it to an axis.
import { useMemo, useRef } from "react";
import { BufferGeometry, Float32BufferAttribute, type Group } from "three";
import { shownResult, type Board, type StatsPick, type StatsTest, type StatsValue } from "../../../core/stats";
import { selected3 } from "../../../core/select";
import { PICK_COLOR } from "../../../core/colors";
import { useStore } from "../../useStore";
import { useBody } from "../select3";
import { resizeBoard, setActiveTest } from "../../../statsActions";
import { claimMenu } from "../SpaceMenu";
import { rename, titleTip } from "../titleTip";
import { Corners } from "./BoardCorners";
import { BRACKET_STEP, layoutBoard, MARGIN, ROW_W } from "./boardGeometry";
import { BoardDots } from "./BoardDots";
import { BoardPlot } from "./BoardPlot";
import { useObjectFrame } from "../tie/portAt";
import { barPress } from "../gesture";
import { TITLE_BAR, TitleBar, titleK } from "../TitleBar";

const RES_LABEL: Record<string, string> = { lowres: "lo-res", highres: "hi-res" };

type Props = { board: Board; test: StatsTest; values: Record<string, StatsValue>; pick: StatsPick; dark: boolean; active: boolean; objectScale: number; playRow: number | null };

export function ResultBoard({ board, test, values, pick, dark, active, objectScale, playRow }: Props) {
  const full = test.results.find((r) => r.resolution === board.res) ?? test.results[0]!;
  const result = shownResult(full, board.hidden);
  const played = playRow ?? -1;
  const layout = useMemo(() => layoutBoard(result, values, test.config.view), [result, values, test.config.view]);
  const group = useRef<Group>(null);
  const body = useBody("board", board.id, group);
  const bar = selected3(useStore(), "board", board.id) ? PICK_COLOR : "#3a6df0";
  const [fg, muted, panel] = dark ? ["#e6e7ea", "#8b919c", "#1c1f24"] : ["#23252a", "#7a7f88", "#ffffff"];
  const { w, h } = layout;
  const bracketRoom = (Math.max(0, ...layout.brackets.map((b) => b.level + 1))) * BRACKET_STEP + 0.2;
  const [x0, x1] = [-w / 2 - MARGIN.left, w / 2 + MARGIN.right];
  const [y0, yTop] = [-h / 2 - MARGIN.bottom, h / 2 + bracketRoom];
  const k = titleK(objectScale * (board.pose.s ?? 1));
  const top = yTop + TITLE_BAR * k;
  const n = test.config.view.show_n ? `  n=${result.n.join("/")}` : "";
  useObjectFrame(`board:${board.id}`, group, [x0, y0, x1, top]);
  const border = useMemo(() => new BufferGeometry().setAttribute("position", new Float32BufferAttribute([
    x0, y0, 0, x1, y0, 0, x1, y0, 0, x1, top, 0, x1, top, 0, x0, top, 0, x0, top, 0, x0, y0, 0,
  ], 3)), [x0, x1, y0, top]);
  const title = `${board.label || test.name || "unsaved test"} · ${result.metric} (${RES_LABEL[result.resolution] ?? result.resolution})${n}`;

  return (
    <group ref={group} position={board.pose.p} quaternion={board.pose.q} scale={objectScale * (board.pose.s ?? 1)} {...body} onContextMenu={() => claimMenu({ kind: "board", id: board.id })}>
      {/* drawn first: a transparent backing sorted after the far rows would veil them */}
      <mesh position={[(x0 + x1) / 2, (y0 + yTop) / 2, -0.02]} renderOrder={-1} onDoubleClick={(e) => e.stopPropagation()}>
        <planeGeometry args={[x1 - x0, yTop - y0]} />
        <meshBasicMaterial color={panel} transparent opacity={0.88} depthWrite={false} side={2} />
      </mesh>
      <TitleBar x={x0} y={yTop} width={x1 - x0} k={k} title={title} color={bar} port={`board:${board.id}`}
        bar={{ onPointerDown: barPress({ kind: "board", id: board.id }), ...titleTip(title), onClick: (e) => e.delta <= 4 && setActiveTest(test.id),
          onDoubleClick: (e) => (e.stopPropagation(), rename({ kind: "board", id: board.id })) }} />
      <lineSegments geometry={border}><lineBasicMaterial color={bar} /></lineSegments>
      <BoardPlot layout={layout} result={result} fg={fg} muted={muted} fade={layout.dots.some((d) => pick.ids.has(d.id)) ? 0.2 : 1} />
      {played >= 0 && layout.rows[played] && (
        <mesh position={[layout.rows[played]!.x, (y0 + yTop) / 2, -0.015]}>
          <planeGeometry args={[ROW_W, yTop - y0]} />
          <meshBasicMaterial color="#ffb000" transparent opacity={0.18} depthWrite={false} side={2} />
        </mesh>
      )}
      <BoardDots board={board.id} layout={layout} values={values} pick={pick} res={result.resolution} fg={fg} mode={board.lines ?? "faint"} />
      {active && <Corners group={group} box={[x0, y0, x1, top]} size={board.pose.s ?? 1} onResize={(s) => resizeBoard(board.id, s)} />}
    </group>
  );
}
