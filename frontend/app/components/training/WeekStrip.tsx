import { StatusDot } from "@/app/components/training/visuals";
import { formatDay, type TrainingSession } from "@/app/lib/training";

// Seven days as a strip, drawn on the deep panel. A day with a session is a button that
// opens it; a day without one is not a control. What is drawn on a day is what is stored:
// one mark per session in its recorded status, or "Rest" where the plan has no swimming.
export function WeekStrip({
  days,
  sessions,
  rest,
  today,
  selected,
  onSelect,
}: {
  days: string[];
  sessions: Map<string, TrainingSession[]>;
  rest: Set<string>;
  today: string;
  selected?: string;
  onSelect?: (day: string) => void;
}) {
  return (
    <ol className="grid grid-cols-7 gap-1 sm:gap-2">
      {days.map((day) => {
        const list = (sessions.get(day) ?? []).filter((s) => s.status !== "replaced");
        const isSelected = day === selected && list.length > 0;
        const minutes = list
          .filter((s) => s.status !== "canceled")
          .reduce((sum, s) => sum + s.minutes, 0);
        const label =
          formatDay(day, { weekday: "long", month: "long", day: "numeric" }) +
          (list.length
            ? `, ${list.length} ${list.length === 1 ? "session" : "sessions"}`
            : rest.has(day)
              ? ", rest day"
              : ", nothing planned");
        const body = (
          <>
            {/* The weekday and the number are one text ("Mon" + "7"), never a bare "Mon". */}
            <span className={`text-[11px] font-medium ${isSelected ? "text-[#0a4a7c]" : "text-sky-100/80"}`}>
              {formatDay(day, { weekday: "short" })}
              <span
                className={`block font-[family-name:var(--font-display)] text-xl leading-tight font-semibold tabular-nums ${isSelected ? "text-[#062a4d]" : "text-white"}`}
              >
                {Number(day.slice(8))}
              </span>
            </span>
            <span className="mt-1.5 flex min-h-2.5 flex-wrap justify-center gap-1">
              {list.slice(0, 3).map((s, i) => (
                <StatusDot key={s.id || i} status={s.status} onLight={isSelected} />
              ))}
            </span>
            <span
              className={`mt-1 text-[11px] leading-tight ${isSelected ? "font-semibold text-[#0a4a7c]" : "text-sky-100/75"}`}
            >
              {list.length ? (minutes ? `${minutes}′` : "") : rest.has(day) ? "Rest" : ""}
            </span>
          </>
        );
        const shape = `flex min-h-[5.25rem] w-full flex-col items-center rounded-2xl px-0.5 py-2 text-center ${
          day === today && !isSelected ? "ring-1 ring-sky-200/70 ring-inset" : ""
        }`;
        return (
          <li key={day}>
            {list.length && onSelect ? (
              <button
                type="button"
                onClick={() => onSelect(day)}
                aria-label={label}
                aria-pressed={isSelected}
                aria-current={day === today ? "date" : undefined}
                className={`${shape} transition focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none ${
                  isSelected ? "bg-white shadow-lg" : "bg-white/12 hover:bg-white/20"
                }`}
              >
                {body}
              </button>
            ) : (
              <div
                role="group"
                aria-label={label}
                aria-current={day === today ? "date" : undefined}
                className={`${shape} ${list.length ? "bg-white/12" : "bg-white/5"}`}
              >
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
