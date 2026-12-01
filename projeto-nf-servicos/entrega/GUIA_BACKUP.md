# Guia do backup do sistema de notas fiscais

**Resumo:** o sistema tem dois tipos de backup.

- **Manual:** você baixa na hora, na tela **Backup** (Excel e JSON).
- **Automático:** um script do Google Drive baixa os dados toda semana e guarda as 12 últimas cópias.

O backup **não leva senhas**.

---

## Parte 1. Atualizar o sistema (uma vez só)

**Passo 1. Colar a função nova no Supabase**

1. Abra o painel do Supabase e entre em **Edge Functions**.
2. Clique na função **nf**.
3. Abra a aba **Code**.
4. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
5. Confirme que **Verify JWT** está **desligado**.
6. Clique em **Deploy**.

**Passo 2. Conferir**

Abra no navegador: `https://gstkfryfsfyglunvamkc.supabase.co/functions/v1/nf?vivo=1`

Deve aparecer: `{"ok":true,"dados":{"vivo":true}}`

**Passo 3. Publicar a tela nova**

Avise-me. Eu só publico o novo **index.html** no GitHub quando você disser "pode publicar".

---

## Parte 2. Baixar um backup agora

1. Entre no sistema como **Administrador**.
2. No menu, clique em **Backup**.
3. Clique em **Baixar backup (Excel)** ou **Baixar backup (JSON)**.

A tela avisa em vermelho quando o último backup tem **7 dias ou mais**.

> **Cuidado:** o arquivo tem dados de fornecedores e de notas fiscais. Guarde em local protegido. Não envie por e-mail comum.

---

## Parte 3. Ligar o backup automático no Google Drive

Use, de preferência, uma **conta institucional do IGESDF**. Os backups ficam no Drive da conta que instalar o script.

**Passo 1. Criar a chave**

1. No sistema, abra **Backup**.
2. Em **Rotina automática**, clique em **Criar a chave**.
3. A chave aparece **uma única vez**. Clique em **Copiar chave** e deixe a janela aberta até terminar o passo 3.

> Não mande a chave por e-mail, WhatsApp ou chat. Quem tem a chave baixa os dados.

**Passo 2. Criar o script**

1. Abra [script.google.com](https://script.google.com) com a conta escolhida.
2. Clique em **Novo projeto**.
3. Dê o nome **Backup Notas Fiscais**.
4. Apague o texto que já está no editor.
5. Cole o conteúdo do arquivo **Backup.gs**.
6. Clique em **Salvar**.

**Passo 3. Guardar a chave no script**

1. No menu da esquerda, clique em **Configurações do projeto** (ícone de engrenagem).
2. Role até **Propriedades do script** e clique em **Adicionar propriedade do script**.
3. Em **Propriedade**, escreva: `CHAVE_BACKUP`
4. Em **Valor**, cole a chave copiada.
5. Clique em **Salvar propriedades do script**.

**Passo 4. Testar**

1. Volte ao **Editor**.
2. Na lista de funções, escolha **testarAgora** e clique em **Executar**.
3. O Google pede permissão. Clique em **Revisar permissões**, escolha a conta e autorize. Se aparecer "app não verificado", clique em **Avançado** e depois em **Acessar Backup Notas Fiscais**. O script é seu, por isso é seguro.
4. Espere terminar. Abra o Drive: deve existir a pasta **Backup - Notas Fiscais IGESDF**, com uma subpasta com a data. Dentro dela ficam o arquivo `.xlsx` e o arquivo `.json`.
5. No sistema, abra **Backup**. A linha "Último backup automático" deve mostrar a data de agora.

**Passo 5. Ligar a rotina**

1. Escolha a função **instalarRotina** e clique em **Executar**.
2. Pronto. Todo dia, perto das 3 h da manhã, o script confere se já passaram 6 dias e meio. Se passaram, faz um backup novo.

---

## O que acontece se algo der errado

| Situação | O que o script faz |
|---|---|
| O sistema está fora do ar | Tenta de novo no dia seguinte. Manda e-mail para a conta dona do script. |
| A chave está errada ou foi trocada | Manda e-mail. Pegue uma chave nova na tela Backup e troque a propriedade `CHAVE_BACKUP`. |
| Errou a chave 5 vezes seguidas | O sistema bloqueia a rotina por 15 minutos. O script tenta de novo no dia seguinte. |
| Não conseguiu gerar o `.xlsx` | Deixa a planilha do Google na pasta. O JSON fica normal. |

## Perguntas comuns

**Como trocar a chave?** No sistema: **Backup** > **Trocar a chave**. A chave antiga para de valer na hora. Cole a nova na propriedade `CHAVE_BACKUP`.

**Como desligar o backup automático?** No script, execute **removerRotina**.

**Quantas cópias ficam?** As 12 mais novas. As mais antigas vão para a lixeira do Drive, onde ficam por 30 dias.

**Como restaurar?** O backup serve para **consulta e para recuperar dados com ajuda da equipe técnica**. O sistema ainda não tem botão de restaurar.
