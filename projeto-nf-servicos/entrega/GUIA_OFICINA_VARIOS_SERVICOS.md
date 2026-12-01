# Guia da versão 1.7: oficina com vários serviços

**Resumo:** a oficina agora pode atender **vários serviços**. Faça os passos abaixo nesta ordem.

## O que muda

- **Cadastro da oficina:** o campo passa a ser **Serviços da oficina**. Escolha um ou mais. Pelo menos um é obrigatório.
- **Lista de oficinas:** mostra uma coluna **Serviços** com os códigos de cada oficina.
- **Nota fiscal:** ao escolher o serviço, aparecem as oficinas que atendem aquele serviço.
- **Importação:** na aba **Oficinas**, a coluna agora se chama **Códigos dos serviços**. Escreva vários códigos separados por ponto e vírgula (exemplo: `10101; 10122`). O nome antigo da coluna ("Código do serviço") continua funcionando.
- **Backup:** inclui a tabela nova (`OFICINA_SERVICOS`).

## Passo 1. Banco de dados

1. No painel do Supabase, abra **SQL Editor**.
2. Cole o conteúdo do arquivo **03_oficina_varios_servicos.sql** e clique em **Run**.
3. O arquivo só cria uma tabela nova e copia nela o serviço que cada oficina já tem. Nada é apagado. Pode rodar de novo sem problema.

## Passo 2. Colar a função nova

1. Abra **Edge Functions** e clique em **nf**. Abra a aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 3. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**.

> **Atenção:** se você colar a função antes do Passo 1, o sistema dá erro ao ler as oficinas. Faça o Passo 1 primeiro.

## Para reverter

Cole de volta o **index.ts** da versão anterior. A tabela nova fica no banco e não atrapalha a versão antiga. A versão antiga continua vendo o primeiro serviço de cada oficina.
