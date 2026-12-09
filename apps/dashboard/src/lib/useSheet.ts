import { useEffect, useRef } from 'react'

/** Painel lateral (`<dialog className="sheet">`): abre ao montar; fechar ou Esc chamam `onClose`. */
export function useSheet(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return { ref, close: () => ref.current?.close(), props: { onClose, onCancel: onClose } }
}
