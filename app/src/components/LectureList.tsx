import { useId } from "react";

import type { HistoryRow } from "../api/tauri";
import { byMonth, dayFormat, lineId, sameYear } from "../job/lectures";
import { formatDuration, today } from "../job/units";
import { IconButton } from "./IconButton";
import { Menu, type MenuItem } from "./Menu";

/** Props of {@link LectureList}. */
interface Props {
  /** The lectures to list, newest first. */
  rows: readonly HistoryRow[];
  /** The ids of the new ones, whose titles are yellow. */
  fresh?: ReadonlySet<number>;
  /** Whether to cut them into months. */
  months: boolean;
  /** Opens a lecture's transcript. */
  onOpen: (id: number) => void;
  /** The lines of a lecture's menu. */
  menuOf: (row: HistoryRow) => readonly MenuItem[];
}

/** The lectures, one line each: title, length, day and a menu, under their months or as one list. */
export function LectureList({ rows, months, ...rest }: Props) {
  if (!months) return <Rows rows={rows} day={dayFormat(rows, today())} label="Your lectures" {...rest} />;
  return byMonth(rows).map(({ month, rows: ofMonth }) => (
    <Month key={month} month={month} rows={ofMonth} {...rest} />
  ));
}

/** Props of {@link Month}: the list's, for one month. */
type MonthProps = Omit<Props, "months"> & {
  /** The month, for example `December 2026`. */
  month: string;
};

/** One month's heading and lectures. */
function Month({ month, ...rest }: MonthProps) {
  const id = useId();
  return (
    <>
      <h3 className="lectures-month" id={id}>
        {month}
      </h3>
      <Rows labelledBy={id} day={sameYear(today())} {...rest} />
    </>
  );
}

/** Props of {@link Rows}: the list's, with its name and how a day is written. */
type RowsProps = Omit<Props, "months"> & {
  /** The list's name for screen readers. */
  label?: string;
  /** The id of the heading that names it instead. */
  labelledBy?: string;
  /** Writes a lecture's day. */
  day: (day: string) => string;
};

/** The lines of one list. */
function Rows({ rows, fresh, label, labelledBy, day, onOpen, menuOf }: RowsProps) {
  return (
    <ul className="lectures-rows" aria-label={label} aria-labelledby={labelledBy}>
      {rows.map((row) => (
        <li className="lecture" key={row.id}>
          <button className="lecture-title" id={lineId(row.id)} type="button" title={row.title} onClick={() => onOpen(row.id)}>
            {fresh?.has(row.id) ? <mark>{row.title}</mark> : row.title}
          </button>
          <span className="lecture-length">{formatDuration(row.duration)}</span>
          <span className="lecture-day">{day(row.date)}</span>
          <Menu
            label={row.title}
            items={menuOf(row)}
            button={(props) => <IconButton {...props} icon="more" label={`More for ${row.title}`} />}
          />
        </li>
      ))}
    </ul>
  );
}
