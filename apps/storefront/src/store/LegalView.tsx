import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Tracking } from '@/lib/tracking';
import { CookieSettings } from './CookieConsent';
import type { AccountInfo } from '@/lib/account';

/** Data da versão dos textos (a mesma `termsVersion` que a API grava no aceite). */
const UPDATED = '18 de dezembro de 2026';

type StoreLegal = AccountInfo['store'];

/** "O Google Analytics e a Meta (Facebook e Instagram)". */
const measuredBy = (t: Tracking, capital = false) => {
  const text = [t.ga4Id && 'o Google Analytics', t.metaPixelId && 'a Meta (Facebook e Instagram)'].filter(Boolean).join(' e ');
  return capital ? text.replace(/^./, (c) => c.toUpperCase()) : text;
};

/** "Loja X (Razão Social, CNPJ 00.000.000/0000-00)". */
function who(s: StoreLegal) {
  const extra = [s.legalName && s.legalName !== s.name ? s.legalName : '', s.document ? `${s.document.length > 14 ? 'CNPJ' : 'CPF'} ${s.document}` : '']
    .filter(Boolean)
    .join(', ');
  return extra ? `${s.name} (${extra})` : s.name;
}

function Contact({ s }: { s: StoreLegal }) {
  const ways: ReactNode[] = [];
  if (s.email) ways.push(<a key="e" href={`mailto:${s.email}`}>{s.email}</a>);
  if (s.whatsapp) {
    ways.push(
      <a key="w" href={`https://wa.me/55${s.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">
        WhatsApp {s.whatsapp}
      </a>,
    );
  }
  if (!ways.length) return <>pelos canais de atendimento informados no site</>;
  return (
    <>
      {ways.map((w, i) => (
        <span key={i}>
          {i > 0 && ' ou '}
          {w}
        </span>
      ))}
    </>
  );
}

function Legal({ title, other, children }: { title: string; other: { href: string; label: string }; children: ReactNode }) {
  return (
    <article className="sp-legal">
      <header className="sp-page-head">
        <h1>{title}</h1>
        <p>Atualizada em {UPDATED}</p>
      </header>
      {children}
      <p className="sp-legal-other">
        Veja também: <Link href={other.href}>{other.label}</Link>
      </p>
    </article>
  );
}

export function TermsView({ store: s }: { store: StoreLegal }) {
  return (
    <Legal title="Termos de uso" other={{ href: '/privacidade', label: 'Política de privacidade' }}>
      <p>
        Estes termos valem para quem navega, cria uma conta ou compra na loja virtual de {who(s)}, chamada aqui de “loja”. A loja funciona na
        plataforma Opta Commerce, da apantech, que fornece o site e os sistemas de pedido. Quem vende os produtos e responde pela venda é a
        loja.
      </p>

      <h2>1. Sua conta</h2>
      <p>
        Para finalizar uma compra, você precisa de uma conta, criada com e-mail e senha ou com sua conta do Google ou do Facebook. Você pode
        navegar e montar a sacola sem conta.
      </p>
      <ul>
        <li>Informe dados verdadeiros e mantenha-os atualizados, porque eles são usados no pagamento, na nota fiscal e na entrega.</li>
        <li>A senha é pessoal. Se suspeitar de uso indevido, troque-a ou fale com a loja.</li>
        <li>A loja pode suspender contas usadas para fraude ou em desacordo com estes termos.</li>
        <li>Você pode excluir sua conta quando quiser, em Minha conta.</li>
      </ul>

      <h2>2. Preços, estoque e pedidos</h2>
      <ul>
        <li>Os preços estão em reais e podem mudar sem aviso. Vale o preço mostrado na hora de fechar o pedido.</li>
        <li>O frete é calculado pelo CEP de entrega e aparece antes do pagamento.</li>
        <li>
          Ao fechar o pedido, os produtos ficam reservados para você até o fim do prazo de pagamento: 1 hora no Pix e 2 horas no cartão. Sem
          pagamento nesse prazo, o pedido é cancelado e os produtos voltam ao estoque.
        </li>
        <li>O pedido é confirmado quando o pagamento é aprovado. Você acompanha o andamento na página do pedido e em Minha conta.</li>
      </ul>

      <h2>3. Pagamento</h2>
      <p>
        Os pagamentos por Pix e cartão de crédito são processados pelo Asaas, instituição de pagamento autorizada pelo Banco Central. Nas
        compras avulsas, os dados do cartão são digitados na página segura do Asaas e não passam pela loja nem pela plataforma. Nas
        assinaturas mensais, o cartão é digitado no site da loja e enviado por conexão segura direto ao Asaas, sem ser gravado pela loja nem
        pela plataforma. Ficam guardados só a bandeira e os quatro últimos números, para você reconhecer o cartão.
      </p>

      <h2 id="assinatura">4. Assinatura mensal</h2>
      <p>Alguns produtos são vendidos por assinatura: você recebe o produto todo mês e paga automaticamente no cartão de crédito.</p>
      <ul>
        <li>
          <strong>Cobrança automática:</strong> a primeira mensalidade é cobrada na hora da assinatura e as próximas, no mesmo dia dos meses
          seguintes, no cartão informado, sem precisar de nova autorização. A cobrança só começa depois que você aceita estas condições.
        </li>
        <li>
          <strong>Valor:</strong> a mensalidade é o preço do produto mais o frete até o seu endereço, os dois calculados na assinatura. O
          valor fica o mesmo enquanto a assinatura durar, mesmo que o preço do produto mude no site.
        </li>
        <li>
          <strong>Entrega:</strong> cada mensalidade paga gera um pedido, enviado ao endereço da assinatura. Você acompanha cada envio em
          Minha conta.
        </li>
        <li>
          <strong>Cartão recusado:</strong> se a cobrança de um mês não for aprovada, o Asaas tenta de novo nos dias seguintes. O envio do
          mês sai quando o pagamento for aprovado.
        </li>
        <li>
          <strong>Cancelamento a qualquer momento:</strong> cancele quando quiser em <Link href="/conta">Minha conta</Link>, sem multa, sem
          prazo mínimo e sem precisar falar com ninguém. O cancelamento vale na hora: nenhuma nova mensalidade é cobrada. O mês que você já
          pagou continua valendo e o produto dele é enviado. Se preferir, peça o cancelamento à loja: <Contact s={s} />.
        </li>
        <li>
          <strong>Arrependimento:</strong> o direito de desistir em até 7 dias depois de receber o produto, previsto no item 6, vale para
          cada entrega da assinatura.
        </li>
        <li>Para excluir sua conta, cancele antes as assinaturas ativas, para que nenhuma cobrança continue sem acesso à conta.</li>
      </ul>

      <h2>5. Entrega</h2>
      <p>
        A entrega é feita por transportadoras ou pelos Correios. O prazo informado conta a partir do envio. Confira o endereço antes de pagar:
        uma entrega que não se completa por endereço incorreto pode gerar um novo frete.
      </p>

      <h2>6. Arrependimento, trocas e defeitos</h2>
      <ul>
        <li>
          Você pode desistir da compra em até 7 dias depois de receber o produto, como garante o artigo 49 do Código de Defesa do Consumidor.
          O valor pago, incluindo o frete, é devolvido.
        </li>
        <li>
          Produto com defeito pode ser reclamado em até 30 dias (não duráveis) ou 90 dias (duráveis) depois do recebimento, ou depois de o
          defeito aparecer, se ele estiver oculto.
        </li>
        <li>
          Para desistir, trocar ou reclamar, fale com a loja: <Contact s={s} />.
        </li>
      </ul>

      <h2>7. Uso do site</h2>
      <p>
        Fotos, textos e marcas do site pertencem à loja ou aos seus fornecedores. Não é permitido copiar o conteúdo para fins comerciais nem
        tentar acessar áreas ou dados de outras pessoas.
      </p>

      <h2>8. Mudanças nestes termos</h2>
      <p>
        A loja pode atualizar estes termos. A data no topo mostra a versão em vigor. Mudanças importantes são avisadas no site antes de valer.
      </p>

      <h2>9. Contato e foro</h2>
      <p>
        Dúvidas sobre estes termos: <Contact s={s} />. Fica eleito o foro do domicílio do consumidor, como prevê o Código de Defesa do
        Consumidor.
      </p>
    </Legal>
  );
}

export function PrivacyView({ store: s, slug, tracking }: { store: StoreLegal; slug: string; tracking: Tracking | null }) {
  return (
    <Legal title="Política de privacidade" other={{ href: '/termos', label: 'Termos de uso' }}>
      <p>
        Esta política explica como {who(s)} trata os dados pessoais de quem usa esta loja virtual, de acordo com a Lei Geral de Proteção de
        Dados (Lei 13.709/2018, a LGPD).
      </p>

      <h2>1. Quem cuida dos seus dados</h2>
      <ul>
        <li>
          <strong>A loja</strong> é a controladora: decide como e para que seus dados são usados.
        </li>
        <li>
          <strong>Opta Commerce (apantech)</strong> é a operadora: mantém o site, a conta e os pedidos em nome da loja, seguindo as instruções
          dela.
        </li>
      </ul>

      <h2>2. Dados que coletamos</h2>
      <ul>
        <li>
          <strong>Conta:</strong> nome, e-mail e senha (guardada de forma cifrada, ninguém consegue lê-la). Se você entrar com Google ou
          Facebook, recebemos de lá só o seu nome, o e-mail e um identificador da conta. Nunca recebemos a sua senha desses serviços.
        </li>
        <li>
          <strong>Compras:</strong> CPF, celular, endereço de entrega, produtos comprados, valores e forma de pagamento.
        </li>
        <li>
          <strong>Navegação:</strong> a sacola fica guardada no seu próprio navegador. Usamos um cookie essencial para manter você conectado à
          sua conta.
        </li>
        {tracking && (
          <li>
            <strong>Cookies de medição:</strong> só se você aceitar no aviso de cookies, {measuredBy(tracking)} registram as páginas vistas, os
            produtos colocados na sacola e as compras, com um identificador do seu navegador. Servem para entender as visitas e medir os anúncios
            da loja (consentimento).
          </li>
        )}
      </ul>

      <h2>3. Para que usamos</h2>
      <ul>
        <li>Criar e manter sua conta e mostrar seus pedidos (execução de contrato).</li>
        <li>Processar o pagamento, emitir nota fiscal e entregar os produtos (execução de contrato e obrigação legal).</li>
        <li>Responder dúvidas, trocas e reclamações (execução de contrato).</li>
        <li>Prevenir fraudes e proteger sua conta (legítimo interesse).</li>
        <li>Enviar novidades e ofertas, só se você autorizar. Você pode cancelar a qualquer momento (consentimento).</li>
      </ul>

      <h2>4. Com quem compartilhamos</h2>
      <p>Só com quem precisa dos dados para concluir a sua compra:</p>
      <ul>
        <li>
          <strong>Asaas</strong>, que processa o pagamento: nome, e-mail, CPF, celular e valor. Na assinatura mensal, também os dados do
          cartão e o CEP e número do endereço do titular, que o Asaas usa para guardar o cartão e fazer as cobranças mensais.
        </li>
        <li>
          <strong>Melhor Envio, Correios e transportadoras</strong>, que fazem a entrega: nome, endereço e dados do pacote.
        </li>
        <li>
          <strong>Opta Commerce (apantech)</strong>, que mantém o site e os sistemas da loja.
        </li>
        {tracking && (
          <li>
            {measuredBy(tracking, true)}, só se você aceitar os cookies de medição: páginas vistas, produtos e valores das compras, sem nome, e-mail
            nem CPF.
          </li>
        )}
        <li>Autoridades públicas, quando a lei exigir.</li>
      </ul>
      <p>
        Seus dados não são vendidos nem cedidos para publicidade de terceiros.
        {tracking && ' Os cookies de medição, se aceitos, servem para medir as visitas e os anúncios da própria loja.'}
      </p>

      {tracking && (
        <>
          <h3>Cookies de medição</h3>
          <CookieSettings slug={slug} />
        </>
      )}

      <h2>5. Por quanto tempo guardamos</h2>
      <ul>
        <li>Dados da conta: enquanto ela existir. Ao excluir a conta, os dados de login são apagados.</li>
        <li>Pedidos e notas: pelo prazo exigido pela legislação fiscal e de defesa do consumidor (em geral, 5 anos), mesmo após a exclusão da conta.</li>
      </ul>

      <h2>6. Seus direitos</h2>
      <p>
        Você pode pedir a confirmação de que tratamos seus dados, o acesso a eles, a correção, a portabilidade, a exclusão e a revogação do
        consentimento. A conta pode ser excluída a qualquer momento em <Link href="/conta">Minha conta</Link>. Para os outros pedidos, fale
        com a loja: <Contact s={s} />. Você também pode procurar a Autoridade Nacional de Proteção de Dados (ANPD).
      </p>

      <h2>7. Segurança</h2>
      <p>
        O site usa conexão segura (HTTPS) e as senhas são guardadas cifradas. Nas compras avulsas, os dados do cartão são digitados direto no
        ambiente do Asaas. Na assinatura mensal, eles passam pelo site só para serem enviados ao Asaas e não são gravados nem registrados:
        guardamos apenas a bandeira e os quatro últimos números. O acesso aos dados é restrito a quem precisa deles para atender você.
      </p>

      <h2>8. Mudanças nesta política</h2>
      <p>
        Esta política pode ser atualizada. A data no topo mostra a versão em vigor. Mudanças importantes são avisadas no site antes de valer.
      </p>
    </Legal>
  );
}
