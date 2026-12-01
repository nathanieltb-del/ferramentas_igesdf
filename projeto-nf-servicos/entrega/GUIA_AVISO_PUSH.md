# Guia do aviso no computador (push)

**Resumo:** quando um processo do Diário é entregue a você, o computador mostra um aviso no canto da tela, como um e-mail novo. Isso funciona mesmo com o sistema fechado, desde que o navegador esteja aberto.

O aviso diz só: **"Você recebeu um novo processo no Diário."** Não leva número de processo nem nome de fornecedor.

## O que você precisa fazer

Não há mudança no banco de dados e **não há chave para copiar**. O sistema cria a chave de envio sozinho e guarda no banco.

**Passo 1. Colar a função nova**

1. No painel do Supabase, abra **Edge Functions** e clique em **nf**.
2. Abra a aba **Code**. Apague o código antigo e cole o conteúdo de **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

**Passo 2. Publicar a tela**

Avise-me. Publico **index.html** e **sw.js** só quando você disser **"pode publicar"**. Os dois arquivos precisam ir juntos.

## Como cada pessoa liga o aviso

Só quem está ligado a um colaborador (Manutenção > Colaboradores) vê esta opção.

1. Entre no sistema. Aparece a pergunta: **"Quer receber um aviso neste computador…"**.
2. Clique em **Ativar o aviso**.
3. O navegador pergunta. Clique em **Permitir**.
4. Pronto. O botão no menu fica **"Avisos neste computador: ligados"**.

Para desligar, clique no mesmo botão. Cada computador liga uma vez. Cada pessoa pode ligar em até 8 computadores.

Se a pessoa clicou em **Bloquear** antes, o navegador não pergunta de novo. Ela libera no **cadeado ao lado do endereço** e liga pelo botão.

## Como funciona

- O aviso aparece **sempre** no canto da tela. Ao clicar, o sistema abre no Diário.
- Se o sistema estiver aberto, aparece também a janela dentro do sistema, na hora (sem esperar 1 minuto).
- **Quem registra um processo para o próprio colaborador não recebe aviso.** O aviso é só para quem recebe de outra pessoa. Por isso, para testar, peça a outra pessoa para registrar para você.

## Botão "Testar aviso"

Com o aviso ligado, aparece o botão **Testar aviso** no menu. Ele manda um aviso para os seus computadores, sem precisar de outra pessoa.

- Se der certo, a tela diz que o teste foi enviado e o aviso aparece em poucos segundos.
- Se o navegador não aceitar, a tela mostra o código da recusa. Me envie esse código.
- Se o aviso foi aceito mas não aparece, veja se o Windows está em **"Não incomodar"** ou se as notificações do Edge/Chrome estão ligadas nas configurações do Windows.

Cada envio fica anotado em **Supabase > Edge Functions > nf > Logs**, com uma linha como "Aviso no computador: 1 de 1 aceitos".

## Limites

- Funciona no Chrome e no Edge. No iPhone, só com o sistema instalado na tela inicial.
- O navegador precisa estar aberto no computador. Se estiver fechado, o aviso chega quando ele abrir.
- Se a TI bloquear notificações no navegador, o aviso não aparece.
- Em computador **compartilhado**, o aviso continua chegando depois que a pessoa sai do sistema. Quem sair deve **desligar o aviso** antes.

## Primeiro teste de verdade

1. Ligue o aviso com o seu usuário, ligado a um colaborador.
2. Peça a outra pessoa para registrar um processo no Diário para esse colaborador.
3. Em poucos segundos deve aparecer o aviso. Se não aparecer, me diga o navegador que usou.

## Para reverter

Cole de volta o **index.ts** anterior na função **nf**. Se já tiver publicado a tela, o botão de aviso continua aparecendo, mas o sistema não tenta mais enviar nada.
