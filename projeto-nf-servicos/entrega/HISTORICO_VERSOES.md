# Histórico de versões

O número da versão aparece no **rodapé do menu** e na **tela de entrada**.
Se a função do Supabase estiver em outra versão, o rodapé mostra um aviso em amarelo: **"Atualize a função"**.

| Versão | Data | O que mudou |
|---|---|---|
| 1.0 | — | Base no Supabase |
| 1.1 | — | Backup |
| 1.2 | — | Serviços, oficinas, Relatório Detalhado e avisos no Diário |
| 1.3 | — | Aviso no computador (push) |
| 1.4 | — | Botão "Testar aviso" |
| 1.5 | 16/11/2026 | Botão copiar Nº do SEI e diagnóstico do aviso |
| 1.6 | 16/11/2026 | Versão no rodapé |
| 1.7 | 17/11/2026 | Oficina com vários serviços (nova tabela no banco: rode a migração 03 antes de colar a função) |
| 1.8 | 17/11/2026 | Mapa de processos: prazos, responsáveis, situação e alertas (novas tabelas no banco: rode a migração 04 antes de colar a função; a rotina diária do aviso no computador é a migração 05, opcional) |
| 1.9 | 17/11/2026 | Mapa de processos: excluir processo, fases com grupo, cadastros de tipo, unidade e documento pendente, campos novos (prioridade, próxima ação, valor, palavra-chave), painel com quadros e tela de Alertas de prazo (rode a migração 06 antes de colar a função) |
| 2.0 | 17/11/2026 | Mapa de processos mais dinâmico: qualquer operador cria tipo, unidade, fase e etiqueta na hora, no formulário; saem Quem pediu, Documento pendente, Próxima ação e Valor; painel gerado pelas fases e cadastros existentes; relatórios em Excel e PDF no Painel, Processos e Alertas; fases iniciais: Em análise, Aguardando manifestação de outra unidade, Suspenso e Concluído (rode a migração 07 antes de colar a função) |
| 2.1 | 18/11/2026 | Painel do administrador (Manutenção, só administrador): espaço do banco, registros, backup, aviso diário do Mapa e uso por dia em gráfico. Não precisa de migração: cole a função e depois publique a tela. A tela "Uso do sistema" passou para dentro do painel |
| 2.2 | 18/11/2026 | Quem está online: faixa no alto de todas as telas, para todos os perfis, com a quantidade e os nomes de quem usou o sistema nos últimos 5 minutos (rode a migração 08 antes de colar a função) |
| 2.3 | 19/11/2026 | Diário com rateio: caixa "Processo com rateio" e número de repetições; cada repetição vira uma linha, dividida pela regra justa entre quem recebe hoje; etiqueta "Rateio 3 de 10" na lista; sem suporte a celular daqui em diante (rode a migração 09 antes de colar a função) |
| 2.4 | 01/12/2026 | CNPJ repetido só alerta (cadastro e importação, que agora usa CNPJ + razão social); rateio exige o número da NF de cada linha e a situação passa a valer por linha; tela do MV com valor líquido e CPRB; relatório detalhado com a coluna Observações (tela, Excel e PDF) e tabela ajustada ao cartão; selo "Falta a NF" nas linhas de rateio antigas, que se corrigem pela edição (rode a migração 10 antes de colar a função) |
| 2.5 | 07/12/2026 | Base "valor bruto menos outro imposto" na tributação do fornecedor (ex.: PIS e COFINS = bruto − ISS); impostos PIS, COFINS e CSLL separados; relatórios e lista de notas mostram uma coluna para cada imposto que aparecer; Diário abre do dia 1º do mês até hoje; tela do MV com as bases do PIS, COFINS e CSLL quando a nota tem esses impostos (entram no "Copiar tudo"); marca "Nota chegou em atraso" com a data em que chegou e novo relatório "Notas em atraso" (tela, Excel e PDF) (rode a migração 11 antes de colar a função) |
| 2.6 | 08/12/2026 | Diário distribui em revezamento: recebe quem está há mais tempo sem receber, entre os marcados em "Quem recebe hoje"; quem volta de férias, folga ou recesso entra na roda sem acumular processos (sem SQL) |
| 2.6 (ajuste) | 09/12/2026 | Só a tela: o relatório "Retenções por imposto" agrupa as notas pelo mês da data de emissão (coluna "Mês de emissão") e o filtro abre em "Data de emissão". A função não muda |
| 2.7 | 14/12/2026 | Perfil Consulta mais restrito: não vê o Diário, o Mapa de processos nem a Manutenção (menu, endereço direto e função). Também deixa de receber avisos do Diário e do Mapa. Continua com Dashboard, Notas fiscais e Relatórios. Sem SQL: cole a função e depois publique a tela |

As datas das versões 1.0 a 1.4 não foram registradas.

## Como aumentar a versão (a cada nova entrega)

1. Abra o arquivo `fonte/versao.json`.
2. Troque o número e a data. Exemplo: `{ "numero": "2.0", "data": "20/11/2026" }`.
3. Gere os arquivos de novo. O número entra na função (`index.ts`) e na tela (`index.html`).
