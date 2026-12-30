# Balcão (nome provisório)

Caixa para lojas físicas, para várias lojas ao mesmo tempo (SaaS): leitor de código de barras, baixa de estoque, etiquetas e fechamento do dia, com uma API para a loja virtual usar o mesmo estoque.

## Rodar no computador

```bash
npm install
cp .env.example .env    # preencha DEMO_PASSWORD
npm run seed:demo       # cria a "Loja Demonstração" com peças
npm run dev             # API em :3434 e caixa em http://localhost:5174
```

| Comando         | O que faz                                           |
| --------------- | --------------------------------------------------- |
| `npm run check` | Lint, tipos, testes e build: rode antes de entregar |
| `npm test`      | Só os testes                                        |

## Arquitetura

O mesmo desenho da loja SanMoove: `packages/contracts` (validação compartilhada), `packages/ui-kit` (motor de temas, com a paleta própria do Balcão), `apps/api` (Fastify, camadas domínio → aplicação → infraestrutura → apresentação, com as fronteiras checadas pelo ESLint) e `apps/pdv` (React).

- **Várias lojas no mesmo banco.** Toda tabela tem `store_id` e todo método de repositório recebe a loja. Os testes conferem que uma loja não lê, não vende e não edita o que é de outra.
- **Venda é uma transação.** Numerar, gravar e baixar o estoque acontecem juntos; faltou peça, nada é gravado. O caixa manda um `clientId`: reenviar depois de uma queda não duplica a venda.
- **Estoque só muda com histórico.** Vendas, cancelamentos, entradas, perdas, contagens e integrações ficam registrados com quem fez. Editar a peça não mexe no saldo.
- **Código de barras.** EAN-13, UPC-A e EAN-8 têm o dígito verificador conferido. Peça sem código ganha um EAN-13 interno começando com `20`, faixa reservada para uso dentro da loja. As etiquetas (50 x 30 mm) saem pela impressão do navegador.
- **Integração (v1).** O dono cria uma chave em "Integrações"; só o hash fica no banco. A loja virtual consulta `GET /api/integration/v1/stock` e avisa cada venda em `POST /api/integration/v1/movements` com uma `idempotencyKey`. Peça nova entra por `POST /api/integration/v1/products`, que só acrescenta os SKUs que faltam e não traz dados fiscais: sem preenchê-los na tela Peças, a NFC-e dela não sai. Venda externa nunca é recusada: se passar do estoque, o saldo para em zero e a falta fica registrada.

- **Equipe.** Quem é dono cadastra as pessoas do caixa. Elas vendem e ajustam estoque; cancelar venda, cadastrar peça, ver a equipe e criar chaves fica com o dono (403 para as outras).
- **Sem internet.** O caixa guarda o catálogo no aparelho (atualizado a cada 5 minutos) e continua bipando. A venda sem conexão fica numa fila local com a hora em que aconteceu e é enviada sozinha quando a internet volta, sem duplicar. No servidor ela entra mesmo se o estoque já tiver acabado: o saldo para em zero e a venda aparece com "Faltou peça" para conferir. Venda guardada há mais de 7 dias é recusada. A tela do caixa fica guardada por um service worker, só no build publicado.
- **Loja SanMoove.** O site usa a API v1 para enviar as próprias mudanças e copiar o saldo daqui (veja o README da SanMoove). Os SKUs precisam ser iguais nos dois.

## NFC-e (emissão própria, direto na Sefaz-SP)

Fica em `domain/fiscal`, `application/fiscal` e `infrastructure/fiscal`, no leiaute 4.00, para o Simples Nacional (CRT 1). O grupo IBS/CBS só é exigido desse regime em 2027.

- **Junto com a venda.** A nota é montada, assinada com o A1 da loja (XMLDSig RSA-SHA1, C14N) e enviada em modo síncrono. Volta autorizada, recusada (com o motivo) ou, se a Sefaz não responder, sai em **contingência off-line** (tpEmis 9). Uma rotina reenvia a cada minuto, dentro do prazo de 24 horas.
- **Se faltar dado fiscal na peça**, a venda vale e a nota espera: depois de corrigir, use "Emitir NFC-e" em Vendas do dia. A nota recusada volta com o mesmo número.
- **Cancelamento** é feito na Sefaz em até 30 minutos (evento 110111), antes de cancelar a venda. Se a Sefaz recusar, a venda continua de pé.
- **Segredos.** Certificado, senha e CSC ficam cifrados com AES-256-GCM, com a chave em `FISCAL_SECRET_KEY` (obrigatória em produção). A tela nunca devolve esses dados.
- **XMLs** ficam guardados com o protocolo (`nfeProc`) e podem ser baixados para o contador. A loja precisa mantê-los por 5 anos.
- **DANFE NFC-e** de 80 mm com QR Code v2 (CSC), CPF na nota e os avisos de homologação e contingência.
- **Testes:** a assinatura é conferida por uma biblioteca independente, e o fluxo completo roda contra uma Sefaz simulada no formato SOAP real. `SEFAZ_SIMULATOR=true` liga um simulador para desenvolvimento e demonstração; a configuração o recusa em produção.

## Ainda não existe

- **Revisão do contador.** O CSOSN, o CFOP e os CSTs sugeridos na tela da peça são comuns no Simples Nacional, mas quem confirma é o contador de cada loja.
- **Homologação de verdade.** Precisa do credenciamento na Sefaz-SP, do CSC e do certificado A1 da loja. Pontos a confirmar nela: o QR Code da contingência off-line e os endereços dos web services.
- **Inutilização de números.** Hoje a nota recusada é emitida de novo com o mesmo número; a inutilização de faixas (NFeInutilizacao4) ainda não existe.
- **Tributos aproximados.** A Lei 12.741 pede o valor dos tributos no DANFE, e a tabela do IBPT ainda não está no sistema.
- **Venda feita sem internet no caixa** ganha a NFC-e quando chega ao servidor, e não na hora, porque o certificado fica no servidor e não no aparelho.
- **Assinatura e cobrança das lojas.** Depende de escolher preço, planos e o meio de cobrança.
- **Banco:** SQLite para o piloto. Para muitas lojas, trocar por PostgreSQL muda só a infraestrutura.
