# Guia da versão 1.8: Mapa de processos

**Resumo:** o sistema ganha o **Mapa de processos**. Ele controla os processos do SEI, os prazos, quem responde por cada um e os avisos de vencimento. Faça os passos abaixo **nesta ordem**.

## O que muda

- **Menu novo "Mapa de processos"**, com duas telas:
  - **Painel:** mostra quantos processos estão vencidos, quantos vencem nos próximos dias, quantos estão sem prazo e quantos estão sem responsável. Mostra também os próximos vencimentos e a carga por responsável.
  - **Processos:** lista com filtros (pesquisa, situação, prazo, responsável, etiqueta). Tem os botões **Novo processo**, **Editar**, **Inativar** e **Reativar**.
- **Cada processo** tem: número do SEI, assunto, origem, etiqueta do SEI, data de recebimento, prazo (ou "sem prazo"), responsável, acompanhantes, situação e observação.
- **Situações:** Aberto, Em andamento, Aguardando, Concluído e Arquivado. Só os três primeiros geram aviso.
- **Quem pode fazer o quê:**
  - Operador, Gestor e Administrador: cadastram, mudam prazo e mudam situação.
  - Gestor e Administrador: inativam e reativam processos e cuidam das **etiquetas do SEI** (menu Manutenção).
  - Consulta: só vê.
- **Etiquetas do SEI:** novo cadastro em **Manutenção > Etiquetas do SEI**. Cada etiqueta corresponde a uma classificação usada no SEI.
- **Avisos de prazo:**
  - **Janela ao entrar no sistema** para o responsável e os acompanhantes.
  - **Aviso no computador** (o mesmo botão "Ligar avisos neste computador" do Diário). Quem recebe um processo novo como responsável também é avisado.
  - Cada pessoa escolhe os **dias de antecedência** em **Meus alertas** (padrão: 7, 3 e 1 dia antes, no dia e depois de vencer). O Administrador muda o padrão do sistema.
- **Backup:** inclui as tabelas novas (etiquetas, processos e acompanhantes).

> **Atenção:** o aviso no computador agora usa um texto único para todos os avisos: "Você tem um aviso novo no sistema." Isso vale também para os avisos do Diário. O computador precisa fechar e abrir o navegador para atualizar o arquivo de avisos (sw.js).

## Passo 1. Banco de dados

1. No painel do Supabase, abra **SQL Editor**.
2. Cole o conteúdo do arquivo **04_mapa_processos.sql** e clique em **Run**.
3. O arquivo só cria tabelas novas e uma coluna nova. Nada é apagado. Pode rodar de novo sem problema.

## Passo 2. Colar a função nova

1. Abra **Edge Functions** e clique em **nf**. Abra a aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 3. Rotina diária de avisos (opcional)

Sem este passo, o sistema avisa quando a pessoa **entra** e quando alguém a indica como responsável. Com este passo, o sistema também avisa **no computador, todo dia útil às 08h** (horário de Brasília), mesmo que a pessoa ainda não tenha aberto o sistema.

1. No **SQL Editor**, cole o conteúdo do arquivo **05_rotina_alertas_mapa.sql** e clique em **Run**.
2. O resultado deve mostrar uma linha `nf-alertas-mapa` com `active = true`.
3. Rode este passo **depois** do Passo 2.

## Passo 4. Publicar a tela

Avise-me. Só publico o novo **index.html** e o **sw.js** quando você disser **"pode publicar"**.

> **Atenção à ordem:** se você colar a função antes do Passo 1, o sistema dá erro. Se publicar a tela antes dos Passos 1 e 2, o menu novo aparece, mas dá erro ao abrir.

## Para reverter

- Cole de volta o **index.ts** da versão 1.7 e peça-me a tela anterior.
- As tabelas novas ficam no banco e não atrapalham a versão antiga.
- Para parar a rotina diária: `select cron.unschedule('nf-alertas-mapa');`

## Fora desta versão

- Histórico de andamentos de cada processo.
- Importação da planilha de processos (a planilha de exemplo não foi importada).
- Feriados: os prazos contam em **dias corridos**.
