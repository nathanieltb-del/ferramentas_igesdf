# Guia da versão 2.1: Painel do administrador

**Resumo:** um menu novo, **Manutenção > Painel do administrador**, mostra em uma tela só o espaço do banco, o backup, o aviso diário do Mapa e o uso do sistema. **Só o administrador vê.** Não precisa rodar nenhum SQL. Faça os passos abaixo **nesta ordem**.

## O que o painel mostra

- **Quatro cartões no topo:**
  - **Espaço usado no banco**, com o percentual do limite (500 MB no plano gratuito). O selo diz "Com folga", "Passando de 60%" ou "Quase cheio" (85% ou mais).
  - **Registros no sistema:** a soma de todas as tabelas de dados.
  - **Último backup:** quando foi e se está "Em dia" ou "Atrasado" (mais de 7 dias).
  - **Aviso diário do Mapa:** quando rodou pela última vez e se está "Em dia" ou "Atrasado" (mais de 4 dias sem rodar).
- **Espaço do banco:** barra de uso, quanto são os dados do sistema e quanto é a parte interna do Supabase, e as 8 tabelas que mais ocupam espaço, com a quantidade de registros.
- **Backup:** último backup baixado à mão, último backup automático do Google Drive, se a chave da rotina existe e um atalho para a tela **Backup**.
- **Aviso diário de prazos do Mapa:** última execução, resultado (quantos alertas e para quantas pessoas), agendamento (segunda a sexta, às 8h de Brasília) e última chamada do agendador.
- **Uso por dia:** gráfico de barras com os pedidos de cada dia. Barra **vermelha** = o dia teve erros (os dias com erro também aparecem escritos). Abaixo, a tabela de cada dia, com tempo de trabalho e o que mais gasta.
- **Botão Atualizar** na parte de cima. Ele recarrega os números.

## O que muda no menu

- A tela **Uso do sistema** saiu do menu. O mesmo quadro agora fica dentro do painel, em **Uso por dia > Ver a tabela de cada dia**.
- O endereço antigo (`#/uso`) leva ao painel.
- O painel **não aparece** para Gestor, Operador e Consulta.
- Abrir o painel **não entra** na conta de uso do sistema.

## Passo 1. Colar a função nova

1. No painel do Supabase, abra **Edge Functions** e clique em **nf**. Abra a aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 2. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**.

> **Ordem:** cole a função antes de publicar a tela. Com a tela nova e a função antiga, o painel dá erro ao abrir. Com a função nova e a tela antiga, nada muda.

## Se o limite de espaço mudar

O limite de 500 MB é o do plano gratuito. Se trocar de plano, rode este SQL no **SQL Editor**, com o novo limite em MB (exemplo: 8 GB = 8192):

```sql
insert into config (chave, valor) values ('limite_banco_mb', '8192')
on conflict (chave) do update set valor = excluded.valor;
```

## Para reverter

Cole de volta o **index.ts** da versão 2.0 e peça-me a tela anterior. O painel não grava nada no banco, então não há nada a desfazer.

## Limites desta versão

- **Agendamento:** o painel lê a tarefa diária e a última execução do agendador do Supabase. Se o banco não deixar a função ler essas informações, a tela diz "Não consegui ler o agendamento". A última execução do aviso, tirada do registro de eventos, continua valendo.
- **Backup automático:** o painel mostra o **resultado** (quando o último chegou). Ele não vê se o agendamento do script do Google Drive está ligado. Para isso, abra o script e confira o ícone **Gatilhos**.
- **Alertas:** o painel mostra o problema na tela. Ele não envia e-mail nem aviso no computador.
