import type { GraphRow } from "@/lib/agent"

/** Line colours, one per column (repeating). Readable on the light and the dark background. */
const COLORS = [
  "#3b82f6",
  "#22c55e",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#14b8a6",
  "#ef4444",
  "#64748b",
]
const color = (column: number) => COLORS[column % COLORS.length]

/** Width of one column, the height of a row, and how many columns are drawn at most. */
export const LANE_WIDTH = 14
export const ROW_HEIGHT = 44
export const MAX_COLUMNS = 8

const x = (column: number) => LANE_WIDTH / 2 + column * LANE_WIDTH
const MID = ROW_HEIGHT / 2

/** The piece of the commit graph in one row: lines above and below the dot, and the dot itself. */
export function CommitGraph({
  row,
  width,
  merge,
}: {
  row: GraphRow
  /** The number of columns of the whole graph. */
  width: number
  /** The commit has several parents. */
  merge: boolean
}) {
  const columns = Math.min(width, MAX_COLUMNS)
  const cx = x(row.column)
  return (
    <svg
      aria-hidden="true"
      width={columns * LANE_WIDTH}
      height={ROW_HEIGHT}
      className="shrink-0"
      fill="none"
      strokeWidth={1.75}
      strokeLinecap="round"
    >
      {row.through.map((c) => (
        <line
          key={`t${c}`}
          x1={x(c)}
          y1={0}
          x2={x(c)}
          y2={ROW_HEIGHT}
          stroke={color(c)}
        />
      ))}
      {row.top.map((c) => (
        <path
          key={`u${c}`}
          d={`M ${x(c)} 0 C ${x(c)} ${MID * 0.6}, ${cx} ${MID * 0.4}, ${cx} ${MID}`}
          stroke={color(c)}
        />
      ))}
      {row.bottom.map((c) => (
        <path
          key={`d${c}`}
          d={`M ${cx} ${MID} C ${cx} ${MID * 1.6}, ${x(c)} ${MID * 1.4}, ${x(c)} ${ROW_HEIGHT}`}
          stroke={color(c)}
        />
      ))}
      <circle
        cx={cx}
        cy={MID}
        r={4}
        stroke={color(row.column)}
        className={merge ? "fill-background" : undefined}
        fill={merge ? undefined : color(row.column)}
        strokeWidth={merge ? 2 : 0}
      />
    </svg>
  )
}
