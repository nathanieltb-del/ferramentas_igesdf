# Guia da versão 2.2: quem está online

**Resumo:** uma faixa no alto de todas as telas mostra **quantas pessoas estão online** e **quem são**. Todos os perfis veem. Faça os passos abaixo **nesta ordem**.

## O que muda

- **A faixa:** aparece abaixo do cabeçalho, em todas as telas, no computador e no celular. Exemplos:
  - *Só você está online agora.*
  - *3 pessoas online agora: Ana Lima, Gil Souza, Rui Alves.*
- **Quem conta como online:** quem usou o sistema nos **últimos 5 minutos**, com a aba aberta e visível.
- **O que aparece:** só o **nome**. Não aparece e-mail, perfil nem a tela em que a pessoa está.
- **Quem vê:** todos os usuários, inclusive Consulta.
- **Como atualiza:** ao abrir o sistema e a cada **2 minutos**. A faixa também atualiza quando a pessoa volta para a aba. Com a aba escondida, o sistema não consulta e, depois de 5 minutos, a pessoa sai da lista.
- **Quem sai do sistema** deixa de aparecer em até 5 minutos.
- **Pessoa inativa** (usuário desativado) nunca aparece.

## O que não muda

- Nada muda nas notas, nos processos nem no backup. A lista de online **não entra no backup**, porque é dado de passagem.
- O **Último acesso** da tela Usuários continua sendo o horário do último login.
- Estes pedidos **não entram** na conta do painel de uso.

## Aviso para a equipe

A faixa mostra o nome de quem está usando o sistema. Vale avisar a equipe antes de publicar, por respeito à privacidade. Se preferir, posso limitar a faixa ao administrador.

## Passo 1. Banco de dados

1. No painel do Supabase, abra **SQL Editor**.
2. Cole o conteúdo do arquivo **08_presenca.sql** e clique em **Run**.
3. O arquivo só cria uma tabela pequena (uma linha por pessoa). Ele **não mexe em nenhum dado**. Pode rodar de novo sem problema.
4. O resultado deve mostrar **0** pessoas na tabela. Ela se enche sozinha quando a equipe usa o sistema.

## Passo 2. Colar a função nova

1. Abra **Edge Functions** e clique em **nf**. Abra a aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 3. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**.

> **Ordem:** rode o SQL antes de colar a função. Se colar a função antes, a faixa some e o sistema segue normal, mas a lista de online não funciona até o SQL rodar.

## Custo no plano gratuito

Cada pessoa com a aba aberta faz **1 consulta a cada 2 minutos**. Com 10 pessoas, 8 horas por dia, são cerca de **2.400 consultas por dia**, ou **50 mil por mês**. O limite gratuito de chamadas da função é de **500 mil por mês**. Ou seja, a faixa usa cerca de **10%** do limite, além do uso normal.

## Para reverter

Cole de volta o **index.ts** da versão 2.1 e peça-me a tela anterior. A tabela `presenca` pode ficar no banco, sem atrapalhar.

## Fora desta versão

- Mostrar a tela em que cada pessoa está (mais invasivo; só com regra clara de uso).
- Aviso quando alguém entra ou sai.
- Lista de online no painel do administrador com horário de cada pessoa.
