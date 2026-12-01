# Guia da versão 2.0: Mapa de processos dinâmico

**Resumo:** quem cadastra o processo agora **cria na hora** o tipo, a unidade, a fase e a etiqueta. O painel se monta sozinho com o que estiver cadastrado. Há relatórios em **Excel** e **PDF**. Faça os passos abaixo **nesta ordem**.

## O que muda

- **Criar na hora:**
  - Ao lado de **Tipo de processo**, **Unidade responsável (SEI)**, **Fase** e **Etiqueta do SEI** há o botão **Novo**.
  - O botão abre uma janela pequena. A pessoa escreve o nome e clica em **Criar**. O item novo já fica escolhido.
  - Na **fase**, a pessoa também escolhe o **grupo**: Em curso (o prazo gera alerta), Suspenso ou Encerrado.
  - **Quem pode:** Operador, Gestor e Administrador.
  - **Nome repetido:** o sistema não cria outro item. Ele escolhe o que já existe. Maiúsculas e acentos não contam.
  - **Item inativo:** o sistema avisa e pede a um Gestor que reative.
  - Gestor e Administrador continuam renomeando e inativando em **Manutenção**.
- **Campos retirados do processo:** Quem pediu, Documento pendente, Detalhe do documento pendente, Próxima ação, Data da próxima ação e Valor. O menu **Documentos pendentes** também saiu.
  - Os dados antigos **ficam guardados no banco**, sem uso. Nada se perde.
- **Fases iniciais:** Em análise, Aguardando manifestação de outra unidade, Suspenso e Concluído. Os usuários criam as outras.
- **Painel dinâmico:**
  - Um **cartão para cada fase** cadastrada, com a quantidade e o grupo. Fase nova aparece sozinha.
  - Quadros por **responsável**, **tipo de processo**, **unidade** e **etiqueta do SEI**. Cada linha tem **Ver processos**.
  - Cartões de alerta: vencidos, vencem em breve, em curso sem prazo, sem responsável e prioridade alta.
- **Relatórios:**
  - Botões **Baixar Excel** e **Baixar PDF** no **Painel**, em **Processos** e em **Alertas de prazo**.
  - Em Processos e Alertas, o arquivo traz **só o que a tela mostra** (pesquisa e filtros). O cabeçalho do arquivo diz quais filtros valem.
  - O **Excel** tem colunas a mais: acompanhantes, datas de abertura e de conclusão, palavra-chave, observação e se o cadastro está ativo.
  - O **PDF** é uma folha A4 deitada, só com as colunas principais.
  - No Painel, o arquivo traz o resumo: totais e uma tabela com fase, responsável, tipo, unidade e etiqueta.
  - **Quem baixa:** qualquer pessoa que consegue ver a tela.

## Passo 1. Banco de dados

1. No painel do Supabase, abra **SQL Editor**.
2. Cole o conteúdo do arquivo **07_mapa_dinamico.sql** e clique em **Run**.
3. O arquivo **não apaga** processos, colunas nem tabelas. Só arruma a lista de fases. Pode rodar de novo sem problema.
4. Rode **depois** do 06 e **antes** do Passo 2.
5. No fim, o resultado mostra as fases e quantos processos usam cada uma.

**Como ficam as fases:**

| Situação | O que acontece |
|---|---|
| Em análise, Suspenso e Concluído | Ficam como estão |
| Aguardando manifestação de outra área | Vira **Aguardando manifestação de outra unidade** |
| Outras fases da migração 06 **sem processo** | São removidas |
| Outras fases da migração 06 **com processo** | Continuam, no fim da lista |
| Fases criadas por pessoas no sistema | Nunca são apagadas |

## Passo 2. Colar a função nova

1. Abra **Edge Functions** e clique em **nf**. Abra a aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 3. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**.

> **Atenção à ordem:** se você colar a função antes do Passo 1, a lista de fases fica com nomes antigos. Se publicar a tela antes dos Passos 1 e 2, o botão **Novo** dá erro.

## Para reverter

- Cole de volta o **index.ts** da versão 1.9 e peça-me a tela anterior.
- As colunas e a tabela antigas continuam no banco. A versão 1.9 volta a usá-las.
- Itens criados na hora (tipos, unidades, fases, etiquetas) continuam cadastrados.

## Fora desta versão

- A tela **Relatórios** do menu (notas fiscais) não mudou. Os relatórios do Mapa ficam dentro do próprio Mapa.
- **Excluir** item cadastrado (tipo, unidade, fase, etiqueta) não existe. Use **Inativar** em Manutenção.
- O prazo conta em dias corridos, sem feriados.
