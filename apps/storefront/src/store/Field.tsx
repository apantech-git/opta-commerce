import { type ReactNode, useId } from 'react';

export type FieldProps = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };

/** Campo de formulário da loja: rótulo, entrada e a mensagem de erro ou dica ligada a ela. */
export function Field({
  label,
  error,
  hint,
  wide,
  narrow,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  wide?: boolean;
  narrow?: boolean;
  children: (props: FieldProps) => ReactNode;
}) {
  const id = useId();
  const note = error || hint ? `${id}-note` : undefined;
  return (
    <div className={`sp-field${wide ? ' is-wide' : ''}${narrow ? ' is-narrow' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(error && { 'aria-invalid': true as const }), ...(note && { 'aria-describedby': note }) })}
      {error ? (
        <span id={note} className="sp-field-error">
          {error}
        </span>
      ) : hint ? (
        <span id={note} className="sp-field-hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
