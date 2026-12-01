# Guia: levar o Sistema de Notas Fiscais para o Supabase

**Resumo:** o sistema continua com as mesmas telas. Só muda onde os dados ficam: saem da planilha Google e vão para um banco de dados (PostgreSQL) no Supabase. O sistema antigo (Apps Script) continua funcionando até você aprovar o novo.

Tempo estimado: 1 hora, na primeira vez.

---

## Antes de começar

- **Aprovação da instituição.** Os dados das notas são do IGESDF. Antes de usar dados reais em um serviço de terceiros, peça autorização da TI e do encarregado de dados (LGPD). Para testar, use a sua conta pessoal, como combinamos.
- **Nunca me envie senhas ou chaves.** Para continuar, eu só preciso do **endereço da função** (passo 5). Não envie a senha do banco, a chave `service_role` nem senhas de usuários.
- **Nada é publicado no GitHub sem a sua confirmação.** O site atual continua como está.

---

## Passo 1. Criar o projeto no Supabase

1. Entre em supabase.com e faça login.
2. Clique em **New project**.
3. Nome: `notas-fiscais`. Região: **South America (São Paulo)**.
4. Crie uma **senha do banco** e guarde no seu gerenciador de senhas. O sistema não precisa dela.
5. Espere o projeto ficar pronto (1 a 2 minutos).

## Passo 2. Criar as tabelas

1. No menu da esquerda, abra **SQL Editor** e clique em **New query**.
2. Abra o arquivo `01_esquema.sql`, copie **todo** o texto e cole no editor.
3. Clique em **Run**.
4. No fim do resultado aparece a coluna **chave_de_instalacao**. **Copie esse valor.** Você usa no passo 4.

## Passo 3. Criar a função (o "cérebro" do sistema)

1. No menu, abra **Edge Functions** e clique em **Deploy a new function** (pelo editor do navegador).
2. Nome da função: **nf** (letras minúsculas).
3. Apague o texto de exemplo, abra o arquivo `index.ts`, copie **todo** o texto e cole.
4. Clique em **Deploy**.
5. Abra as configurações da função `nf` e **desligue a verificação de JWT** (opção "Verify JWT" ou "Enforce JWT verification"; o nome pode variar). O sistema tem login próprio. Se ficar ligada, todo pedido dará erro 401.
6. O endereço da função é:
   `https://SEU-CODIGO.supabase.co/functions/v1/nf`
   (o "SEU-CODIGO" aparece em **Project Settings > General**, campo *Reference ID*).

> Se o editor do navegador não aceitar o arquivo (ele tem cerca de 135 KB), me avise. Existe outro caminho, pelo programa de linha de comando do Supabase.

## Passo 4. Criar o administrador

1. Abra no navegador (troque os dois valores em maiúsculas):
   `https://SEU-CODIGO.supabase.co/functions/v1/nf?instalar=CHAVE&email=SEU_EMAIL`
2. A tela mostra uma **senha temporária**. Ela aparece **uma única vez**. Anote.
3. Essa chave só funciona enquanto não existe nenhum usuário. Depois, ela é apagada.

## Passo 5. Me enviar o endereço

Envie na conversa **somente** o endereço da função (passo 3, item 6).

Eu gero o `index.html` já ligado a ele e envio para você. **Não publico nada.** Para testar, você abre o arquivo direto no computador (duplo clique).

## Passo 6. Trocar a senha temporária

1. Abra o `index.html` no computador.
2. Entre com o e-mail e a senha temporária. O sistema pede uma senha nova. Troque.

## Passo 7. Exportar os dados da planilha

1. No Apps Script do sistema antigo, clique em **+** ao lado de **Arquivos** e escolha **Script**.
2. Dê o nome **Exportar** e cole o texto de `Exportar.gs`. (O `Code.gs` não é alterado.)
3. Escolha a função **exportarParaSupabase** e clique em **Executar**. Autorize o acesso ao Drive.
4. Um arquivo `nf_exportacao_….json` aparece no seu Google Drive. **Baixe** para o computador.

A planilha não é alterada. Você pode repetir quando quiser.

## Passo 8. Importar os dados no sistema novo

1. Abra o arquivo `migrar.html` no computador (duplo clique). No primeiro campo, cole o endereço da função, se ele ainda não estiver preenchido.
2. Entre com o administrador **do sistema novo** (passo 6).
3. Escolha o arquivo `.json`. A página mostra quantos registros há em cada tabela.
4. Marque "Entendi" e clique em **Importar agora**. Espere a barra chegar ao fim.
5. No passo 4 da página, entre com o **e-mail e a senha que você usava na planilha** (perfil administrador). A página compara as contagens e mostra "Tudo confere".

Pontos importantes:
- A importação **substitui** os dados do sistema novo pelos da planilha.
- Pode ser repetida: não duplica registros.
- Os usuários da planilha mantêm as senhas atuais. No primeiro login, o sistema troca o formato da senha por um mais seguro, sem pedir nada ao usuário.
- Do histórico de ações (LOGS), vão os 3.000 registros mais recentes.
- As numerações (NF-…, HIS-…) continuam de onde pararam.

## Passo 9. Testar com o sistema antigo ainda ligado

Faça esta lista no `index.html` novo:

- [ ] Entrar com seu usuário antigo.
- [ ] Abrir 3 notas antigas e comparar valores e impostos com a planilha.
- [ ] Ver o histórico de uma nota.
- [ ] Criar uma nota de teste e conferir os cálculos.
- [ ] Entrar com um usuário de cada perfil (consulta, operador, gestor).
- [ ] Medir o tempo: abrir a lista de notas e salvar uma nota.

Enquanto testa, **não use os dois sistemas ao mesmo tempo para lançar notas**. Se lançar no antigo, repita os passos 7 e 8 para trazer as novidades.

## Passo 10. Publicar (só quando você mandar)

Quando você aprovar, eu sugiro publicar em uma **pasta nova** do GitHub (por exemplo, `notas-fiscais-supabase/`). Assim o endereço atual continua funcionando e você pode voltar atrás. Só publico depois do seu "pode publicar".

---

## Limites e custos (conferidos nas páginas oficiais do Supabase em 12/11/2026)

Confira de novo em supabase.com/pricing antes de decidir, porque os planos mudam.

| Assunto | Plano gratuito | Plano Pro |
|---|---|---|
| Tamanho do banco | 500 MB por projeto | maior (ver página de preços) |
| Chamadas da função | 500.000 por mês | maior |
| Pausa por inatividade | **Pausa após 1 semana com pouca atividade** (avisa por e-mail 7 dias antes) | Não pausa |
| Cópias de segurança | **Não tem** | Diárias, guardadas por 7 dias |
| Preço | Grátis | A partir de US$ 25 por mês |

O que isso significa para o IGESDF:
- Para **testar**, o plano gratuito serve.
- Para **uso de verdade**, o plano gratuito não é adequado: o projeto pausa se ficar parado e não tem cópia de segurança automática. Planeje o plano Pro, ou faça cópias manuais com a ferramenta de linha de comando do Supabase.
- Ao mudar para a conta do IGESDF, o caminho é: criar o projeto na conta da instituição, repetir os passos 2 a 4 e 7 a 8, e gerar um novo `index.html` com o novo endereço.

## Fontes oficiais

- Pausa de projetos gratuitos: https://supabase.com/kb/faqs/platform/free-project-pausing
- Cópias de segurança no plano gratuito: https://supabase.com/kb/faqs/platform/free-plan-backups
- Preços e limites: https://supabase.com/pricing

---

## Se algo der errado

| Sintoma | O que fazer |
|---|---|
| "Não consegui falar com o sistema" | Confira o endereço e a internet. Abra o endereço da função no navegador: deve aparecer um texto com `ok`. |
| Erro 401 em tudo | A verificação de JWT ainda está ligada (passo 3, item 5). |
| "Não consegui falar com o banco de dados" | Espere 1 minuto e tente de novo. Se o projeto estiver pausado, reative no painel do Supabase. |
| "O sistema está ocupado" | Outra gravação estava em andamento. Tente de novo. |
| Importação parou no meio | Entre de novo na página `migrar.html` e repita. Nada fica duplicado. |
