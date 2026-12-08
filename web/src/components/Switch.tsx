import { useId } from 'react';

interface Props {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange?: (v: boolean) => void;
}

/** A labelled on/off control built on a real checkbox. */
export function Switch({ label, hint, checked, disabled, onChange }: Props) {
  const id = useId();
  return (
    <div className="row">
      <div className="label">
        <label htmlFor={id} style={{ fontSize: 15, fontWeight: 600 }}>{label}</label>
        {hint && <span className="small muted" id={`${id}-h`}>{hint}</span>}
      </div>
      <span className="switch">
        <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled}
          aria-describedby={hint ? `${id}-h` : undefined}
          onChange={(e) => onChange?.(e.target.checked)} />
      </span>
    </div>
  );
}
