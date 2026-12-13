import type { Metadata } from 'next'
import LegalPage from '@/components/LegalPage'

export const metadata: Metadata = { title: 'Privacidade · Money Saver' }

export default function Privacidade() {
  return (
    <LegalPage title="Política de privacidade" updated="11/11/2026">
      <p>
        A Money Saver é uma aplicação pessoal de gestão de despesas, de uso privado.
        O titular e responsável pelos dados é Pedro Pires.
      </p>

      <h2>Que dados guarda</h2>
      <p>
        Contas, saldos, transações (data, valor, moeda, descrição e contraparte),
        categorias, orçamentos, pagamentos recorrentes, bens, dívidas e investimentos
        registados pelo titular.
      </p>

      <h2>Acesso ao banco</h2>
      <p>
        A ligação ao banco é feita através da Enable Banking, só com o consentimento
        do titular dado no próprio banco, e é apenas de leitura: a aplicação consulta
        saldos e transações e não pode fazer pagamentos nem alterar nada no banco.
      </p>

      <h2>Onde ficam os dados</h2>
      <p>
        Os dados ficam guardados no Supabase, na região de Zurique (Suíça). O acesso
        está restrito ao titular da conta.
      </p>

      <h2>Partilha</h2>
      <p>
        Os dados não são partilhados com terceiros, vendidos nem usados para
        publicidade.
      </p>

      <h2>Retirar o consentimento</h2>
      <p>
        O consentimento de acesso ao banco pode ser retirado a qualquer momento, nas
        Definições da aplicação (Bancos → Remover) ou diretamente no banco.
      </p>

      <h2>Contacto</h2>
      <p>EMAIL_CONTACTO</p>
    </LegalPage>
  )
}
