import { dismiss, useToasts } from '../lib/toast.ts'
import { Icon } from './Icon.tsx'

export function Toaster() {
  const toasts = useToasts()
  return (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} type="button" className="toast" data-leaving={t.leaving || undefined} onClick={() => dismiss(t.id)}>
          <span className="toast-icon" aria-hidden="true">
            <Icon name="check" size={14} strokeWidth={2.8} />
          </span>
          {t.text}
        </button>
      ))}
    </div>
  )
}
