/** Anterior/Próxima no pé das listas. Some quando cabe tudo numa página. */
export function Pager({
  page,
  total,
  limit,
  update,
}: {
  page: number
  total: number
  limit: number
  update: (next: Record<string, string>) => void
}) {
  const pages = Math.max(1, Math.ceil(total / limit))
  if (pages <= 1) return null
  return (
    <div className="pager">
      <span>
        Página {page} de {pages}
      </span>
      <div>
        <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => update({ pagina: String(page - 1) })}>
          Anterior
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => update({ pagina: String(page + 1) })}>
          Próxima
        </button>
      </div>
    </div>
  )
}
