# Guia da versão 1.9: Mapa de processos mais completo

**Resumo:** agora dá para **excluir** processos. O Mapa também ganha **fases editáveis**, novos cadastros, campos novos, um painel com quadros e a tela **Alertas de prazo**. Faça os passos abaixo **nesta ordem**.

## O que muda

- **Excluir processo (novo):**
  - O botão **Excluir** aparece na lista de processos. Só **Gestor** e **Administrador** usam.
  - O sistema pede confirmação. A exclusão é **definitiva**: some o processo, os acompanhantes e os avisos dele.
  - O **histórico** e o **registro de eventos** guardam quem excluiu e como o processo estava.
  - Para tirar o processo da lista sem apagar, continue usando **Inativar**.
- **Fases (substituem as situações):**
  - Novo cadastro em **Manutenção > Fases do Mapa**. Cada fase pertence a um **grupo**:
    - **Em curso:** gera aviso de prazo.
    - **Suspenso:** não gera aviso.
    - **Encerrado:** não gera aviso e preenche a data de conclusão.
  - Fases iniciais (as da planilha): Em análise, Em instrução, Aguardando manifestação do Nucon, Em análise jurídica, Aguardando assinatura, Encaminhado p/ aprovação, Aprovado, Em execução, Aguardando manifestação de outra área, Comunicação Interna do Núcleo, Suspenso, Concluído e Arquivado.
  - Você pode renomear, inativar ou criar fases. **Atenção:** se mudar o grupo de uma fase, muda o aviso de **todos** os processos que estão nela.
- **Cadastros novos (menu Manutenção):** Tipos de processo, Unidades do SEI, Fases do Mapa e Documentos pendentes.
- **Campos novos no processo:** tipo, unidade, fase, prioridade (Alta, Média, Baixa), documento pendente, próxima ação, data da próxima ação, palavra-chave e valor em reais (opcional).
- **Nome mudou:** "Data de recebimento" agora é **"Data de abertura"**. Os dados são os mesmos.
- **Painel:** ganhou cartões novos (prioridade alta, com documento pendente, suspensos, encerrados, valor total) e quadros por **responsável**, **tipo de processo** e **fase**. Clique em um cartão ou em uma linha do quadro para ver os processos.
- **Tela nova "Alertas de prazo"** (menu Mapa de processos): mostra só os processos vencidos, que vencem hoje ou que estão dentro do prazo de aviso.
- **Filtros novos** na lista: fase, tipo, unidade, prioridade e documento pendente.
- **Backup:** inclui as quatro tabelas novas.

## Passo 1. Banco de dados

1. No painel do Supabase, abra **SQL Editor**.
2. Cole o conteúdo do arquivo **06_mapa_fases_e_campos.sql** e clique em **Run**.
3. O arquivo só cria tabelas e colunas novas. Ele **não apaga nada**. Pode rodar de novo sem problema.
4. No fim, o resultado deve mostrar **0** processos sem fase.
5. Rode este passo **depois** do 04 e **antes** do Passo 2.

**Como ficam os processos que já existem:**

| Situação antiga | Fase nova |
|---|---|
| Aberto | Aberto (fase criada só se algum processo usa) |
| Em andamento | Em andamento (fase criada só se algum processo usa) |
| Aguardando | Aguardando manifestação de outra área |
| Concluído | Concluído |
| Arquivado | Arquivado |

Depois, ajuste cada processo para a fase certa. Pode renomear "Aberto" e "Em andamento", se preferir.

## Passo 2. Colar a função nova

1. Abra **Edge Functions** e clique em **nf**. Abra a aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 3. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**.

> **Atenção à ordem:** se você colar a função antes do Passo 1, o Mapa dá erro. Se publicar a tela antes dos Passos 1 e 2, o menu novo aparece, mas dá erro ao abrir.

## Para reverter

- Cole de volta o **index.ts** da versão 1.8 e peça-me a tela anterior.
- A coluna antiga "situação" **continua no banco**, e as tabelas novas ficam lá sem atrapalhar.
- Processos **excluídos** não voltam. Só o histórico fica.

## Fora desta versão

- **Importação da planilha** `Mapa_Processos_SEI.xlsx`: você pediu só como exemplo, então não importei nada.
- **Próxima ação** serve só de informação. Ela não gera aviso próprio.
- **Feriados:** o prazo conta em dias corridos.
- Histórico de andamentos de cada processo.
