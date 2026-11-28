import type { ReactNode } from "react";

type Props = { name: ReactNode; detail: string; count: number; warnings?: string[]; onRemove?: () => void };

/** An attached file: its name, what was read, how many values were masked. In the composer it can be removed. */
export function FileChip({ name, detail, count, warnings = [], onRemove }: Props) {
  return (
    <div className="file-chip-wrap">
      <span className="file-chip">
        <span className="file-chip-icon" aria-hidden="true">
          ▤
        </span>
        <span className="file-chip-name">{name}</span>
        {detail && <span className="file-chip-detail">{detail}</span>}
        <span className="file-chip-detail">
          {count} {count === 1 ? "value" : "values"} masked
        </span>
        {onRemove && (
          <button type="button" className="file-chip-remove" aria-label="Remove the file" onClick={onRemove}>
            ×
          </button>
        )}
      </span>
      {warnings.length > 0 && (
        <ul className="file-chip-warnings">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
