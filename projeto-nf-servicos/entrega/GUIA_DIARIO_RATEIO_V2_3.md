# Guia da versão 2.3: rateio no Diário

**Resumo:** o Diário agora aceita **processo com rateio**, isto é, um processo com **vários responsáveis**. A pessoa marca uma caixa, informa o **número de repetições** e o sistema cria **uma linha para cada repetição**. Cada linha segue a **regra justa de sempre**. Faça os passos abaixo **nesta ordem**.

## Como usar

1. Em **Diário**, preencha o Nº do SEI, a data e o fornecedor.
2. Marque **Processo com rateio (mais de um responsável)**.
3. Digite o **número de repetições**, de 2 a 50. Exemplo: o processo tem 10 notas, digite **10**.
4. Confira quem está marcado em **Quem recebe hoje**.
5. Clique em **Registrar e distribuir**.

O sistema avisa a divisão. Exemplo: *Processo dividido em 10 linhas: Ana 2, Bruno 4, Gil 4.*

## Como o sistema divide

- Cada linha vai para **quem tem menos processos no mês**. Se houver empate, vai para **quem recebeu há mais tempo**.
- **Cada linha conta como 1 processo** para quem a recebe. A conta do mês é refeita a cada linha. Por isso a divisão termina **equilibrada**.
- Só recebe quem está marcado em **Quem recebe hoje**.
- Quem já tinha mais processos no mês recebe menos linhas. Exemplo: Ana tinha 2, Bruno e Gil tinham 0. Em 10 repetições, Ana recebe 2, Bruno 4 e Gil 4. No fim, os três ficam com 4.

## O que aparece na lista

- Cada linha mostra a etiqueta **Rateio 3 de 10** ao lado da situação.
- Cada linha pode ser **editada, marcada como lançada, excluída e restaurada** sozinha.
- O **Excel** e o **PDF** do Diário ganham a coluna **Rateio**, com "3 de 10".

## Regras

- No rateio, o campo **Colaborador** fica em **Automático** e bloqueado. O sistema divide entre quem recebe hoje.
- Máximo de **50 repetições** por vez.
- Um processo que **já está no Diário** não pode virar rateio, nem ser repetido. O sistema avisa, como antes.
- As linhas do **mesmo rateio** não contam como duplicidade entre si. Trocar uma linha para o SEI de **outro** processo continua barrado.
- Quem tem perfil **Consulta** não registra.
- Cada colaborador ligado a um usuário recebe o **aviso** das suas linhas, como já acontece. Se uma pessoa receber 4 linhas do mesmo processo, o aviso lista as 4 linhas e o computador dela recebe **uma só** notificação.

## Celular

O sistema **não tem mais suporte para celular**, como você pediu. Não ajustei nem testei o layout para celular nesta versão. O código antigo do celular continua no sistema, sem atrapalhar. Se quiser, posso tirá-lo em outra versão.

## Passo 1. Banco de dados

1. No painel do Supabase, abra **SQL Editor**.
2. Cole o conteúdo do arquivo **09_diario_rateio.sql** e clique em **Run**.
3. O arquivo só **acrescenta 3 colunas vazias** na tabela do Diário. Ele **não apaga nem muda nenhum dado**. Pode rodar de novo sem problema.
4. O resultado deve listar 3 nomes: `rateio_id`, `rateio_parte` e `rateio_total`.

## Passo 2. Colar a função nova

1. Abra **Edge Functions** e clique em **nf**. Abra a aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 3. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**.

> **Ordem:** rode o SQL **antes** de colar a função. Se colar a função antes, o Diário dá erro até o SQL rodar.

## Backup

As 3 colunas novas **entram no backup**. O sistema ainda não tem botão de restaurar. Um backup **antigo** não tem essas colunas: nele, todas as linhas são processos comuns.

## Para reverter

Cole de volta o **index.ts** da versão 2.2 e peça-me a tela anterior. As colunas novas podem ficar no banco, sem atrapalhar. As linhas já criadas aparecem como processos comuns.

## Fora desta versão

- Mudar a divisão depois de criada (por exemplo, "passar 2 linhas da Ana para o Gil" de uma vez).
- Excluir o rateio inteiro com um clique.
- Aplicar a situação "lançada" em todas as linhas do rateio de uma vez.
