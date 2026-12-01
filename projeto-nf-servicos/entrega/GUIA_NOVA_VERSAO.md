# Guia da nova versão (serviços, oficinas, relatório detalhado e avisos)

**Resumo:** o banco de dados já está atualizado. Falta colar a função nova e, depois do seu "pode publicar", publicar a tela nova.

## O que muda

- **Diário:** nova coluna **Registrado por**. Mostra quem cadastrou a nota com aquele processo SEI.
- **Fornecedor:** precisa de pelo menos **um serviço**. Na nota, só aparecem os serviços do fornecedor.
- **Oficina:** cada oficina tem **um serviço**. Na nota, a **oficina é obrigatória** e só aparecem as do serviço escolhido.
- **Dados para lançar no MV:** novos campos **Base do INSS**, **Base do IRRF** e **Base do ISS**.
- **Relatórios:** novo **Relatório Detalhado**, com filtros de período (você escolhe a data), competência e fornecedor. Sai em Excel e PDF.
- **Avisos:** quando um processo do Diário é entregue a você, o sistema mostra uma janela e, se você permitir, uma notificação do navegador.

## Passo 1. Banco de dados (já feito)

A migração `02_mudancas_servico_oficina_usuario_colaborador.sql` já foi aplicada. Ela só acrescenta colunas vazias. Nenhum dado foi alterado.

## Passo 2. Colar a função nova

1. No painel do Supabase, abra **Edge Functions** e clique em **nf**.
2. Abra a aba **Code**.
3. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
4. Confirme que **Verify JWT** está **desligado**.
5. Clique em **Deploy**.
6. Confira: `https://gstkfryfsfyglunvamkc.supabase.co/functions/v1/nf?vivo=1` deve mostrar `{"ok":true,"dados":{"vivo":true}}`.

## Passo 3. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**.

> **Atenção:** entre o Passo 2 e o Passo 3, a tela antiga não consegue cadastrar fornecedor nem nota (a função nova exige serviço e oficina). Faça os dois passos em sequência.

## Passo 4. Arrumar os cadastros antigos (administrador ou gestor)

1. **Fornecedores:** abra cada fornecedor antigo e marque os serviços dele. Quem está sem serviço aparece com o selo **Falta o serviço**.
2. **Oficinas:** abra cada oficina e escolha o serviço dela.
3. Notas antigas sem oficina continuam abertas. Escolha a oficina quando for editar.

## Passo 5. Ligar o usuário ao colaborador (avisos)

1. Menu **Manutenção > Colaboradores**.
2. Abra o colaborador.
3. No campo **Usuário do sistema**, escolha o login da pessoa. Salve.
4. Cada usuário só pode estar em um colaborador ativo.

Daí em diante, quando alguém entregar um processo a esse colaborador no Diário:

- a pessoa vê uma janela no sistema;
- se ela tiver permitido, o navegador mostra uma notificação;
- ao entrar no sistema, ela vê o resumo do que chegou enquanto estava fora.

**Como permitir a notificação:** na primeira vez, o navegador pergunta. Clique em **Permitir**. Cada navegador pede uma vez. A notificação só aparece com o sistema aberto em alguma aba.

Quem se cadastra no Diário não recebe aviso do próprio cadastro.

## Para reverter

Se algo der errado, cole de volta o **index.ts** da versão anterior na função **nf**. As colunas novas do banco são vazias e não atrapalham a versão antiga.
