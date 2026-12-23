import css from "./Segmented.module.css";

/** A few choices side by side, one of them in force. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: { value: T; label: string }[];
  /** Null when none of the options is in force. */
  value: T | null;
  onPick: (value: T) => void;
}) {
  return (
    <fieldset className={css.segmented} aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={css.option}
          aria-pressed={o.value === value}
          onClick={() => onPick(o.value)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}
