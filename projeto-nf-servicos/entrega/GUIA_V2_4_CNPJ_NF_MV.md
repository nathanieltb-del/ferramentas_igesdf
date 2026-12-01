# Guia da versão 2.4: CNPJ repetido, NF no rateio, MV e relatório detalhado

**Resumo:** três pedidos da equipe. **Nada foi publicado.** Faça os passos abaixo **fora do horário de uso** e **nesta ordem**.

## 1. Fornecedor com CNPJ repetido: agora só alerta

- O sistema **deixa salvar** dois cadastros com o mesmo CNPJ. A trava acabou.
- Ao salvar, aparece um alerta: *"Atenção: o CNPJ 00.000.000/0001-00 também está em outro cadastro: [nome]. Foi salvo mesmo assim. Confira se não é um cadastro repetido."*
- O alerta só aparece quando o CNPJ é digitado ou alterado. Mudar outra marca (como a CPRB) não repete o alerta.
- Nas listas e na busca, o fornecedor aparece com **CNPJ e razão social**. Assim, os dois cadastros se distinguem pelo nome.

**Importação de planilha**
- Na aba **Fornecedores**, a chave agora é **CNPJ + razão social**. O mesmo CNPJ com razões sociais diferentes **entra como dois cadastros**, com um aviso.
- Se o CNPJ **e** o nome forem iguais, vale como antes: na mesma planilha é linha repetida (erro); se já existe no sistema, a linha é pulada.
- A diferença de maiúsculas, minúsculas e espaços extras **não conta**: "Beta  Filial" e "beta filial" são o mesmo nome.
- **Limite:** as outras abas (Contratos, Tributação, Serviços do fornecedor, Notas) apontam para o fornecedor pelo CNPJ. Se o CNPJ tiver **dois cadastros ativos**, a planilha não sabe qual escolher. A linha dá erro e cita os dois nomes. Para esses fornecedores, lance o vínculo direto no sistema, em Manutenção.

## 2. Rateio: o número da NF é obrigatório em cada linha

- Ao marcar **Processo com rateio** e digitar o número de repetições, a tela mostra **um campo "NF" para cada repetição**.
- Todos são **obrigatórios** e **não podem repetir** entre si. Se mudar o número de repetições, o que já foi digitado fica.
- Cada linha do Diário mostra uma etiqueta **NF 5001**, ao lado de **Rateio 1 de 10**. O colaborador vê qual é a sua nota.
- **Editar** uma linha do rateio permite corrigir o número da NF (não pode ficar vazio nem igual ao de outra linha do mesmo rateio).
- **Alerta:** se a NF digitada já está registrada em Notas fiscais para o mesmo fornecedor, o sistema grava e avisa. Não bloqueia.
- Processo **comum** (sem rateio) não muda: não tem número de NF.

**Situação por linha**
- Cada linha do rateio acompanha **só a nota de mesmo número**. Lançar a NF 5001 deixa lançada só a linha da NF 5001.
- Marcar a linha como lançada ou pendente mexe só na nota dela.
- Se a nota já estava lançada antes de registrar o rateio, a linha já nasce lançada.
- Processo comum continua seguindo todas as notas do SEI, como antes.

## 3. Tela "Dados para lançar no MV"

- **Vlr líquido da NF:** aparece logo depois de "Vlr total da NF", com botão **Copiar**. É o valor bruto menos os impostos retidos que já constam na nota.
- **Fornecedor é contribuinte da CPRB?**: aparece depois das bases dos impostos, como **Sim** ou **Não**, só **para conferir**. Não tem botão de copiar e **não entra no "Copiar tudo"**. A informação vem da marca CPRB do cadastro do fornecedor.
- **Atenção:** o "Copiar tudo" passa a incluir o **Vlr líquido da NF**. Se você cola a lista inteira no SoulMV em ordem, confira essa linha nova.

## 4. Relatório detalhado: observações e visual

- **Nova coluna "Observações":** mostra o texto que o colaborador digitou ao lançar a nota. Ela aparece na tela, no **Excel** e no **PDF**. No PDF, a observação aparece inteira (até 12 linhas).
- **Visual da tabela:** a tabela não escapa mais do cartão branco. Com a letra um pouco menor e o espaçamento ajustado, cada linha ocupa menos altura. Número da NF, SEI, datas e valores ficam em uma linha só.
- **Tela estreita:** se faltar espaço, a tabela **rola para o lado dentro do cartão**. A coluna **Nº da NF fica fixa** à esquerda e um aviso explica a rolagem.
- Esta mudança só mexe na tela. Não precisa de SQL nem de função nova.

## 5. Rateios feitos antes da v2.4 (sem número de NF)

**Problema:** as linhas do rateio da v2.3 não têm número de NF. Por isso cada linha mostra **todas** as notas do processo, e "Registrado por" mostra todos que lançaram.

**Correção, sem mexer nas notas já lançadas:**

1. Publique a v2.4.
2. No Diário, as linhas antigas passam a ter o selo amarelo **Falta a NF**.
3. Em cada linha, clique em **Editar** e informe o **número da NF** daquela linha.
4. A linha passa a mostrar só a sua nota, e o "Registrado por" mostra só quem lançou aquela nota.

- A edição muda **só a linha do Diário**. Nenhuma nota é alterada (o teste confere isso).
- O sistema **não aceita a mesma NF em duas linhas** do mesmo rateio.
- A situação da linha (Pendente/Lançada) passa a seguir só a sua nota.
- O sistema **não adivinha** qual NF é de qual linha, porque o colaborador que lançou nem sempre é o da linha.

## Passo 1. Banco de dados (fora do horário de uso)

1. No painel do Supabase, abra **SQL Editor**.
2. Cole o conteúdo do arquivo **10_cnpj_repetido_e_nf_rateio.sql** e clique em **Run**.
3. O arquivo **só tira a trava do CNPJ e acrescenta 1 coluna vazia** no Diário. Não apaga nem muda dados. Pode rodar de novo.
4. O resultado deve mostrar `ix_fornecedores_cnpj` e `numero_nf`.

> Depois deste SQL e **antes** de colar a função nova, o sistema antigo ainda funciona. A trava de CNPJ do sistema antigo continua valendo até a função nova entrar.

## Passo 2. Colar a função nova

1. Abra **Edge Functions**, clique em **nf** e abra a aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 3. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**. Quem estiver com o sistema aberto deve atualizar a página (Ctrl+F5).

> **Ordem:** SQL, depois função, depois tela. Se a tela entrar antes da função, o rateio grava **sem** o número da NF (a função antiga ignora os campos novos) e o alerta de CNPJ não aparece.

## Para reverter

Cole de volta o **index.ts** da versão 2.3 e peça-me a tela anterior. A coluna nova pode ficar no banco. **Atenção:** se já existirem dois cadastros com o mesmo CNPJ, não dá para voltar a trava única sem antes inativar ou corrigir um deles.

## Fora desta versão

- Importação de Contratos, Tributação e Notas apontar para o fornecedor também pela razão social.
- Mostrar o código do MV ao lado do nome do fornecedor nas listas.
- Importar o número da NF do rateio por planilha.
