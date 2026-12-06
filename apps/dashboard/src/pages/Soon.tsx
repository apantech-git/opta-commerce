import { Link } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { stagger } from '../lib/motion.ts'
import type { NavItem } from '../nav.ts'

/** Página provisória para as telas que ainda não existem. */
export function Soon({ item }: { item: NavItem }) {
  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>{item.label}</h1>
          <p>Esta tela ainda está sendo construída.</p>
        </div>
      </div>
      <section className="card empty reveal" style={stagger(1)}>
        <span className="empty-icon">
          <Icon name={item.icon} size={26} />
        </span>
        <h2>Em breve</h2>
        <p>{item.soon}</p>
        <Link viewTransition to="/" className="btn btn-ghost btn-sm">
          Voltar ao início
        </Link>
      </section>
    </>
  )
}
