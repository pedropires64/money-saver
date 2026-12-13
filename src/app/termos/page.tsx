import type { Metadata } from 'next'
import LegalPage from '@/components/LegalPage'

export const metadata: Metadata = { title: 'Termos · Money Saver' }

export default function Termos() {
  return (
    <LegalPage title="Termos de utilização" updated="11/11/2026">
      <p>
        A Money Saver é uma aplicação pessoal, para uso privado do seu titular
        (Pedro Pires). Não é um serviço público nem está aberta a novos utilizadores.
      </p>

      <h2>Sem garantias</h2>
      <p>
        A aplicação é fornecida tal como está, sem garantias de qualquer tipo. Os
        valores mostrados servem apenas para organização pessoal e podem conter
        erros; não substituem os extratos do banco.
      </p>

      <h2>Acesso ao banco</h2>
      <p>
        A ligação ao banco, através da Enable Banking, é só de leitura e depende do
        consentimento dado no banco, que pode ser retirado a qualquer momento. Ver a{' '}
        <a href="/privacidade">política de privacidade</a>.
      </p>
    </LegalPage>
  )
}
