import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Segmented } from '../components/Segmented.tsx'
import { stagger } from '../lib/motion.ts'
import '../styles/help.css'

type Tab = 'duvidas' | 'pagamentos' | 'termos' | 'privacidade'

const tabs: { value: Tab; label: string }[] = [
  { value: 'duvidas', label: 'Dúvidas frequentes' },
  { value: 'pagamentos', label: 'Pagamentos e taxas' },
  { value: 'termos', label: 'Termos de uso' },
  { value: 'privacidade', label: 'Privacidade' },
]

/** Quem responde pela plataforma (os mesmos dados do site da Apantech). */
const COMPANY = {
  name: 'VINICIUS LUCAS SILVESTRE PROGRAMAS DE COMPUTADOR LTDA (apantech)',
  cnpj: '62.171.577/0001-13',
  city: 'Campinas - SP',
  email: 'contato@apantech.com.br',
}
const POLICY_UPDATED = '18 de dezembro de 2026'
const TERMS_UPDATED = '18 de dezembro de 2026'

/** Ajuda: dúvidas frequentes, pagamentos e taxas, termos de uso e a política de privacidade. A aba fica na URL (`?aba=`). */
export function Help() {
  const [params, setParams] = useSearchParams()
  const tab = tabs.find((t) => t.value === params.get('aba'))?.value ?? 'duvidas'

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Ajuda</h1>
          <p>Como a Opta funciona, quanto custa vender, as regras de uso e como cuidamos dos dados.</p>
        </div>
      </div>
      <div className="settings-tabs help-tabs reveal" style={stagger(1)}>
        <Segmented
          label="Seções da ajuda"
          role="tablist"
          options={tabs}
          value={tab}
          onChange={(v) => setParams(v === 'duvidas' ? {} : { aba: v }, { replace: true })}
          scroll
        />
      </div>
      {tab === 'duvidas' && <Faq />}
      {tab === 'pagamentos' && <Payments />}
      {tab === 'termos' && <Terms />}
      {tab === 'privacidade' && <Privacy />}
      <p className="help-contact reveal" style={stagger(3)}>
        Não achou o que procurava? Escreva para <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>.
      </p>
    </>
  )
}

// ---------- Dúvidas frequentes ----------

const FAQ: { group: string; items: { q: string; a: ReactNode }[] }[] = [
  {
    group: 'Começar a vender',
    items: [
      {
        q: 'O que falta para minha loja vender pelo site?',
        a: (
          <ol>
            <li>
              Cadastre os produtos em <Link to="/produtos">Produtos</Link>, com fotos, preço e estoque.
            </li>
            <li>
              Escolha o modelo e as cores em <Link to="/aparencia">Aparência da loja</Link>.
            </li>
            <li>
              Complete os dados e o endereço em <Link to="/configuracoes">Configurações</Link>. O endereço é de onde os pedidos saem, e o frete é calculado a partir dele.
            </li>
            <li>
              Ative os pagamentos em <Link to="/configuracoes?aba=pagamentos">Configurações &gt; Pagamentos</Link>. Quando o Asaas aprovar a conta, o botão de finalizar a compra aparece na loja.
            </li>
          </ol>
        ),
      },
      {
        q: 'Qual é o endereço da minha loja?',
        a: (
          <p>
            É <strong>nome-da-loja.serv.optacommerce.com.br</strong>. Para mudar o começo do endereço, abra{' '}
            <Link to="/aparencia?etapa=endereco">Aparência da loja &gt; Endereço</Link>. Quem acessar o endereço antigo é levado para o novo.
          </p>
        ),
      },
      {
        q: 'Posso dar acesso para outras pessoas da loja?',
        a: (
          <p>
            Sim, em <Link to="/configuracoes?aba=equipe">Configurações &gt; Equipe</Link>. Quem entra como <strong>Equipe</strong> cuida do dia a dia: pedidos, produtos,
            estoque, clientes e cupons. O financeiro, a aparência e as configurações ficam só com o dono ou a dona da loja.
          </p>
        ),
      },
    ],
  },
  {
    group: 'Produtos, estoque e frete',
    items: [
      {
        q: 'Por que preencher peso e medidas dos produtos?',
        a: (
          <p>
            O frete é calculado pelo Melhor Envio com o peso e as medidas de cada variação. Sem eles, a loja usa uma caixa pequena padrão (300 g, 16 × 11 × 4 cm), e o
            frete pode sair mais barato ou mais caro do que o envio real.
          </p>
        ),
      },
      {
        q: 'O que acontece com o estoque quando alguém compra?',
        a: (
          <p>
            Quando o cliente fecha o pedido, as unidades ficam <strong>reservadas</strong> e ninguém mais consegue comprá-las. Quando o pagamento é confirmado, a reserva vira
            baixa no estoque. Se o Pix não for pago em 1 hora (ou o cartão em 2 horas), o pedido é cancelado sozinho e as unidades voltam para a loja.
          </p>
        ),
      },
      {
        q: 'Como envio o pedido?',
        a: (
          <p>
            Compre a etiqueta no site do Melhor Envio ou da transportadora escolhida pelo cliente (ela aparece no pedido). Depois abra o pedido e use{' '}
            <strong>Marcar como enviado</strong>, informando o código de rastreio. O cliente vê o código na página do pedido.
          </p>
        ),
      },
    ],
  },
  {
    group: 'Pedidos e clientes',
    items: [
      {
        q: 'Como o cliente paga?',
        a: (
          <p>
            Com <strong>Pix</strong>, que aparece na própria loja (QR Code e copia e cola), ou com <strong>cartão de crédito à vista</strong>, na página segura do Asaas.
            Produtos de assinatura mensal são pagos só no cartão, digitado na loja e enviado direto ao Asaas, sem ser gravado pela Opta nem pela sua loja. Parcelamento e
            boleto ainda não estão disponíveis.
          </p>
        ),
      },
      {
        q: 'Como funciona a assinatura mensal?',
        a: (
          <>
            <p>
              Abra um produto e escolha <strong>Assinatura mensal</strong> em Forma de venda. O preço da variação vira a mensalidade, e o frete até o cliente é somado e fica
              fixo. O produto deixa de ir para a sacola: o cliente assina pela página dele, com o cartão de crédito.
            </p>
            <p>
              A primeira mensalidade é cobrada na hora e as próximas todo mês, pelo Asaas. Cada mês pago vira um pedido <strong>Pago</strong> em{' '}
              <Link to="/pedidos">Pedidos</Link>, marcado como assinatura, para você enviar como qualquer outro. Acompanhe quem assina em{' '}
              <Link to="/assinaturas">Assinaturas</Link>.
            </p>
            <p>
              O cliente pode cancelar quando quiser, em Minha conta, no site. O cancelamento vale na hora, e você recebe um aviso aqui e por e-mail. Os meses já pagos
              continuam valendo e precisam ser enviados. As regras completas estão em <Link to="/ajuda?aba=termos">Termos de uso</Link>.
            </p>
          </>
        ),
      },
      {
        q: 'Como ligo o Google Analytics ou o Pixel da Meta?',
        a: (
          <>
            <p>
              Em <Link to="/configuracoes?aba=integracoes">Configurações, Integrações</Link>, cole o ID de medição do Google Analytics 4 (começa com G-) e, se
              quiser, o ID do Pixel da Meta. A loja passa a mandar as visitas, os produtos vistos, a sacola, o início do checkout e as compras.
            </p>
            <p>
              Cole também a chave secreta do Measurement Protocol (no Google Analytics: Administrador, Fluxos de dados, o fluxo da Web). Com ela, a compra
              entra no Google assim que o pagamento é confirmado, mesmo se o cliente pagou o Pix e fechou a página.
            </p>
            <p>
              Com alguma integração ligada, a loja mostra um aviso de cookies e só mede quem aceitar, como pede a LGPD. Os números podem levar até um dia
              para aparecer nos relatórios do Google.
            </p>
          </>
        ),
      },
      {
        q: 'Como conecto o Instagram da loja?',
        a: (
          <>
            <p>
              Em <Link to="/redes-sociais">Redes sociais</Link>, o dono da loja toca em <strong>Conectar Instagram</strong>, entra com a conta e autoriza. A conta precisa ser
              profissional (comercial ou de criador): no app do Instagram, isso fica em Configurações, Tipo de conta e ferramentas.
            </p>
            <p>
              Depois de conectar, você vê seguidores, alcance, visualizações, visitas ao perfil e o desempenho de cada post, e pode responder, ocultar ou apagar comentários.
              Os números vêm da Meta e podem levar até 48 horas para fechar. Contas com menos de 100 seguidores recebem menos detalhes.
            </p>
            <p>
              O acesso é renovado sozinho. Se ele vencer (por exemplo, se a senha do Instagram mudar), aparece um aviso no sino para conectar de novo. A Opta não publica nada
              na sua conta.
            </p>
          </>
        ),
      },
      {
        q: 'Como sei que um pedido foi pago?',
        a: (
          <p>
            Em <Link to="/pedidos">Pedidos</Link>, o status muda para <strong>Pago</strong> sozinho assim que o Asaas confirma o pagamento. Só pedidos pagos entram no
            faturamento e nos números dos clientes.
          </p>
        ),
      },
      {
        q: 'Como o cliente acompanha o pedido?',
        a: (
          <p>
            Depois da compra, o cliente cai na página do pedido, com o pagamento, a entrega e o rastreio. Por enquanto, ele acompanha guardando esse link. Os e-mails
            automáticos de pedido estão chegando.
          </p>
        ),
      },
      {
        q: 'Como cancelo um pedido?',
        a: (
          <p>
            Abra o pedido e use <strong>Cancelar pedido</strong>. Se ainda não foi pago, a reserva é liberada. Se já foi pago e não foi enviado, os produtos voltam para o
            estoque, e a devolução do dinheiro ao cliente é feita por você, no Asaas.
          </p>
        ),
      },
    ],
  },
  {
    group: 'Sua conta',
    items: [
      {
        q: 'Como troco minha senha ou meu nome?',
        a: (
          <p>
            Em <Link to="/conta">Minha conta</Link>, que abre ao clicar no seu nome, no menu lateral. A troca de senha encerra as outras sessões abertas.
          </p>
        ),
      },
    ],
  },
]

function Faq() {
  return (
    <div className="help-stack">
      {FAQ.map((g, gi) => (
        <section key={g.group} className="card reveal" style={stagger(2 + gi)}>
          <div className="card-head">
            <h2>{g.group}</h2>
          </div>
          <div className="faq">
            {g.items.map((it) => (
              <details key={it.q} className="faq-item">
                <summary>{it.q}</summary>
                <div className="faq-answer">{it.a}</div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

// ---------- Pagamentos e taxas ----------

function Payments() {
  return (
    <div className="help-stack">
      <section className="card reveal" style={stagger(2)}>
        <div className="card-head">
          <div>
            <h2>Para onde vai o dinheiro de uma venda</h2>
            <p>O cliente paga a sua loja. Duas partes saem do valor antes de ele ficar disponível para você.</p>
          </div>
        </div>
        <div className="money-flow" role="table" aria-label="Exemplo de uma venda de R$ 100,00">
          <div className="money-row" role="row">
            <span role="cell">O cliente paga</span>
            <strong role="cell">R$ 100,00</strong>
          </div>
          <div className="money-row is-out" role="row">
            <span role="cell">
              Comissão da Opta <small>2% do valor pago, separado pelo split</small>
            </span>
            <strong role="cell">− R$ 2,00</strong>
          </div>
          <div className="money-row is-out" role="row">
            <span role="cell">
              Tarifa do Asaas <small>depende do meio de pagamento (Pix ou cartão)</small>
            </span>
            <strong role="cell">− tarifa</strong>
          </div>
          <div className="money-row is-total" role="row">
            <span role="cell">Fica na sua conta</span>
            <strong role="cell">R$ 98,00 − tarifa</strong>
          </div>
        </div>
        <p className="help-note">
          A Opta não cobra mensalidade nem taxa de cadastro: só os 2% das vendas pagas. Pedido cancelado antes do pagamento não paga nada.
        </p>
      </section>

      <section className="card reveal" style={stagger(3)}>
        <div className="card-head">
          <h2>O que é o split</h2>
        </div>
        <div className="help-prose">
          <p>
            Split é a divisão automática do pagamento no momento em que ele cai. Cada venda paga na sua loja vira uma cobrança na <strong>sua conta no Asaas</strong>, e o
            próprio Asaas separa a parte da Opta e manda para a conta da Opta. Ninguém precisa transferir nada depois, e você não recebe fatura da comissão.
          </p>
          <p>
            Os 2% são calculados sobre o <strong>valor pago pelo cliente</strong> (produtos mais frete, menos descontos), antes da tarifa do Asaas, e enviados como um valor
            fixo em reais. Numa venda de R$ 38,51, por exemplo, a comissão é de R$ 0,77.
          </p>
        </div>
      </section>

      <section className="card reveal" style={stagger(4)}>
        <div className="card-head">
          <h2>Tarifas, prazos e saques</h2>
        </div>
        <div className="faq">
          <details className="faq-item">
            <summary>Quanto o Asaas cobra?</summary>
            <div className="faq-answer">
              <p>
                O Asaas cobra uma tarifa por cobrança recebida, que muda conforme o meio (Pix ou cartão) e as condições da sua conta. A tarifa é descontada do valor da
                venda, direto na sua conta, e aparece no extrato do Asaas. Consulte a tabela atual no próprio Asaas.
              </p>
            </div>
          </details>
          <details className="faq-item">
            <summary>Quando o dinheiro fica disponível?</summary>
            <div className="faq-answer">
              <p>
                Segue o prazo do Asaas para cada meio de pagamento: o Pix costuma ficar disponível logo depois de pago, e o cartão tem um prazo de recebimento maior. O
                saldo e as datas aparecem no Asaas.
              </p>
            </div>
          </details>
          <details className="faq-item">
            <summary>Como saco o dinheiro?</summary>
            <div className="faq-answer">
              <p>
                Pelo Asaas, para a conta bancária cadastrada lá. Use o botão <strong>Abrir o Asaas</strong> em{' '}
                <Link to="/configuracoes?aba=pagamentos">Configurações &gt; Pagamentos</Link>.
              </p>
            </div>
          </details>
          <details className="faq-item">
            <summary>Por que a conta é no Asaas, e não na Opta?</summary>
            <div className="faq-answer">
              <p>
                O dinheiro das vendas é seu e precisa ficar numa conta em seu nome, numa instituição autorizada pelo Banco Central. A Opta abre essa conta para você no
                Asaas, mas não tem acesso ao seu saldo: recebe só os 2% pelo split.
              </p>
            </div>
          </details>
        </div>
      </section>
    </div>
  )
}

// ---------- Termos de uso ----------

function Terms() {
  const c = COMPANY
  return (
    <article className="card legal reveal" style={stagger(2)}>
      <header className="card-head">
        <div>
          <h2>Termos de uso da Opta Commerce</h2>
          <p>As regras para lojas que vendem pela Opta: o que a plataforma faz, o que fica com a loja e como funcionam as assinaturas. Atualizados em {TERMS_UPDATED}.</p>
        </div>
      </header>

      <h3>O serviço</h3>
      <p>
        A Opta Commerce, da {c.name}, CNPJ {c.cnpj}, fornece o painel, a loja virtual e a integração com pagamentos (Asaas) e frete (Melhor Envio). Quem vende os produtos,
        emite a nota fiscal, entrega e atende o cliente é a loja.
      </p>

      <h3>Conta e equipe</h3>
      <ul>
        <li>Os dados da loja precisam ser verdadeiros: eles aparecem para os clientes e são usados para abrir a conta de recebimento no Asaas.</li>
        <li>Quem tem acesso ao painel responde pelo que faz nele. Cada pessoa da equipe usa o próprio login.</li>
        <li>A Opta pode suspender lojas usadas para fraude, produtos ilegais ou em desacordo com estes termos, avisando o motivo.</li>
      </ul>

      <h3>Comissão</h3>
      <p>
        A Opta cobra 2% de cada venda paga (produtos mais frete, menos descontos), separados pelo split do Asaas no momento do pagamento. Não há mensalidade nem taxa de
        cadastro. Em assinaturas, os 2% valem para cada mensalidade paga.
      </p>

      <h3>Vendas, entregas e clientes</h3>
      <ul>
        <li>A loja cumpre o Código de Defesa do Consumidor: preço e frete claros antes do pagamento, entrega no prazo informado e direito de arrependimento em 7 dias.</li>
        <li>Pedidos pagos devem ser enviados. Cancelar um pedido pago obriga a devolver o valor ao cliente, pelo Asaas.</li>
        <li>Os dados dos clientes servem para atender as compras. Novidades e ofertas só vão para quem autorizou.</li>
      </ul>

      <h3 id="assinaturas">Assinaturas mensais</h3>
      <p>Um produto marcado como assinatura mensal é cobrado automaticamente todo mês no cartão do cliente, e cada mês pago vira um pedido para enviar.</p>
      <ul>
        <li>
          <strong>Condições claras:</strong> antes de assinar, o cliente vê a mensalidade (produto mais frete), a data da cobrança e a regra de cancelamento, e precisa
          aceitá-las. A descrição do produto deve dizer o que vem em cada envio.
        </li>
        <li>
          <strong>Valor fixo:</strong> a mensalidade é a combinada na adesão. Mudar o preço do produto no painel não muda as assinaturas que já existem.
        </li>
        <li>
          <strong>Cobrança:</strong> feita pelo Asaas, na conta da loja. A primeira mensalidade é cobrada na hora; as seguintes, no mesmo dia de cada mês. Se o cartão for
          recusado, o Asaas tenta de novo, e o pedido do mês só é criado quando a cobrança passar.
        </li>
        <li>
          <strong>Envio:</strong> cada mês pago aparece em Pedidos como pago e marcado como assinatura, e deve ser enviado como qualquer pedido. Se faltar estoque, o pedido
          é criado mesmo assim e fica marcado para a loja repor antes de enviar.
        </li>
        <li>
          <strong>Cancelamento a qualquer momento:</strong> o cliente cancela quando quiser em Minha conta, no site da loja, sem multa nem prazo mínimo. O cancelamento
          vale na hora: o Asaas para de cobrar e apaga as cobranças pendentes. A loja não pode impedir nem atrasar o cancelamento. Pedidos de cancelamento feitos por
          outros canais (WhatsApp, e-mail) devem ser atendidos pelo painel, em Assinaturas.
        </li>
        <li>
          <strong>Meses já pagos:</strong> continuam valendo depois do cancelamento e precisam ser enviados.
        </li>
        <li>
          <strong>Aviso:</strong> quando um cliente cancela, a loja recebe um aviso no painel e por e-mail.
        </li>
        <li>
          <strong>Dados do cartão:</strong> passam pelo servidor da Opta direto para o Asaas e não são gravados. A loja e a Opta veem só a bandeira e os quatro últimos
          números.
        </li>
      </ul>

      <h3>Disponibilidade</h3>
      <p>
        A Opta trabalha para manter o painel e as lojas no ar o tempo todo, mas pode haver paradas para manutenção ou falhas de fornecedores (hospedagem, Asaas, Melhor
        Envio). Pagamentos e saldo ficam sempre no Asaas, em nome da loja.
      </p>

      <h3>Encerramento</h3>
      <p>
        A loja pode parar de usar a Opta quando quiser. Antes, cancele as assinaturas ativas, para que nenhum cliente continue sendo cobrado, e envie os pedidos já pagos.
        Pedidos e dados fiscais ficam guardados pelos prazos da lei.
      </p>

      <h3>Mudanças e contato</h3>
      <p>
        A Opta pode atualizar estes termos; a data no topo mostra a versão em vigor, e mudanças importantes são avisadas no painel antes de valer. Dúvidas:{' '}
        <a href={`mailto:${c.email}`}>{c.email}</a>.
      </p>
    </article>
  )
}

// ---------- Política de privacidade ----------

function Privacy() {
  const c = COMPANY
  return (
    <article className="card legal reveal" style={stagger(2)}>
      <header className="card-head">
        <div>
          <h2>Política de privacidade da Opta Commerce</h2>
          <p>
            Como a Opta trata dados pessoais no painel e nas lojas virtuais, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018). Atualizada em {POLICY_UPDATED}.
          </p>
        </div>
      </header>

      <h3>Quem somos</h3>
      <p>
        A Opta Commerce é uma plataforma da {c.name}, CNPJ {c.cnpj}, com sede em {c.city}. Contato do encarregado de dados: <a href={`mailto:${c.email}`}>{c.email}</a>.
      </p>

      <h3>Quem decide o que é feito com cada dado</h3>
      <ul>
        <li>
          <strong>Dados de quem usa o painel</strong> (lojistas e equipes): a Opta é a controladora.
        </li>
        <li>
          <strong>Dados dos clientes das lojas</strong> (quem compra): cada loja é a controladora dos dados dos próprios clientes. A Opta trata esses dados em nome da loja,
          como operadora, só para fazer a loja funcionar.
        </li>
      </ul>

      <h3>Quais dados tratamos</h3>
      <ul>
        <li>
          <strong>Conta no painel:</strong> nome, e-mail, papel na loja e senha (guardada só em forma cifrada, que não pode ser lida).
        </li>
        <li>
          <strong>Dados da loja:</strong> nome, razão social, CNPJ ou CPF, e-mail, telefone, WhatsApp e endereço.
        </li>
        <li>
          <strong>Ativação de pagamentos:</strong> faturamento mensal e tipo de empresa (ou data de nascimento), enviados ao Asaas para abrir a conta de recebimento. Os
          documentos pedidos na análise são enviados direto ao Asaas, não à Opta.
        </li>
        <li>
          <strong>Clientes das lojas:</strong> nome, e-mail, celular, CPF, endereço de entrega, produtos comprados, valores, assinaturas (com a bandeira e os quatro últimos
          números do cartão) e a escolha de receber ou não novidades da loja.
        </li>
        <li>
          <strong>Instagram conectado:</strong> nome de usuário, nome, foto e contagem de seguidores da conta, o acesso concedido (guardado criptografado) e um registro diário
          de seguidores. Números dos posts e comentários são lidos da Meta na hora e não ficam guardados. Ao desconectar, tudo isso é apagado.
        </li>
      </ul>

      <h3>Para que usamos</h3>
      <ul>
        <li>Fazer o painel e as lojas funcionarem: catálogo, pedidos, estoque, frete e pagamentos.</li>
        <li>Calcular e receber a comissão da Opta e cumprir obrigações legais e fiscais.</li>
        <li>Proteger as contas e investigar falhas e abusos.</li>
      </ul>
      <p>
        A Opta não vende dados. Os dados dos clientes de uma loja não são usados pela Opta para publicidade nem compartilhados com outras lojas. A loja só pode mandar
        novidades a quem marcou essa opção na compra.
      </p>

      <h3>Com quem compartilhamos</h3>
      <ul>
        <li>
          <strong>Asaas</strong> (instituição de pagamento): dados da loja para abrir a conta de recebimento, e nome, e-mail, celular e CPF do cliente para gerar a cobrança.
          Nas compras avulsas, os dados do cartão são digitados na página do Asaas e não passam pela Opta. Nas assinaturas mensais, o cartão é digitado na loja e passa
          pelo servidor da Opta só para ser enviado ao Asaas, sem ser gravado nem registrado em log; a Opta guarda apenas a bandeira e os quatro últimos números.
        </li>
        <li>
          <strong>Melhor Envio:</strong> CEP de origem e de destino, peso, medidas e valor dos produtos, para cotar o frete.
        </li>
        <li>
          <strong>Meta (Instagram):</strong> só quando a loja conecta a conta. A Opta pede à Meta os números e comentários da conta e envia as respostas, ocultações e
          exclusões feitas no painel.
        </li>
        <li>
          <strong>ViaCEP:</strong> o CEP digitado, para preencher o endereço.
        </li>
        <li>
          <strong>Hospedagem e monitoramento:</strong> o servidor onde a Opta roda e uma ferramenta técnica que registra erros e o tempo de resposta do sistema.
        </li>
      </ul>
      <p>Alguns desses fornecedores podem armazenar dados fora do Brasil, com as garantias previstas no art. 33 da LGPD.</p>

      <h3>Cookies e armazenamento no navegador</h3>
      <p>
        O painel usa um cookie de sessão para manter você conectado e guarda no navegador a escolha de tema claro ou escuro. A loja guarda no navegador a sacola do
        cliente. A Opta não usa cookies de publicidade nem de medição.
      </p>

      <h3>Por quanto tempo guardamos</h3>
      <p>
        Os dados da conta e da loja ficam enquanto a loja estiver ativa. Pedidos e dados ligados a pagamentos ficam pelos prazos exigidos pela lei fiscal (em geral, 5
        anos). Depois disso, são apagados ou anonimizados.
      </p>

      <h3>Segurança</h3>
      <p>
        Todo acesso é feito por HTTPS, as senhas são guardadas de forma cifrada, as chaves de acesso ao Asaas ficam criptografadas, os dados de cada loja ficam isolados
        dos das outras e só a equipe técnica da Opta acessa o servidor.
      </p>

      <h3>Seus direitos</h3>
      <p>
        Você pode pedir confirmação, acesso, correção, anonimização, portabilidade ou exclusão dos seus dados, e revogar consentimentos. Escreva para{' '}
        <a href={`mailto:${c.email}`}>{c.email}</a>; respondemos em até 15 dias. Clientes de uma loja devem falar primeiro com a loja, e a Opta ajuda a loja a atender o
        pedido. Também é possível reclamar à Autoridade Nacional de Proteção de Dados (ANPD).
      </p>
    </article>
  )
}
