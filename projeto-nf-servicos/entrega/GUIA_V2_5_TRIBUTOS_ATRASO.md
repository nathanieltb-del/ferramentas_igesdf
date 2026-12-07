# Guia da versão 2.5: base entre impostos, PIS/COFINS/CSLL, Diário e nota em atraso

**Resumo:** quatro pedidos. **Nada foi publicado.** Faça os passos do fim deste guia **fora do horário de uso** e **nesta ordem**: SQL, função, tela.

## 1. Base "valor bruto menos outro imposto"

Agora a base de um imposto pode ser o **valor bruto menos o valor de outro imposto da mesma nota**.

**Onde configurar:** Manutenção → Fornecedores → **Tributação** → abra o fornecedor → **Adicionar imposto** (ou Editar).
1. Em **Base de cálculo**, escolha **"Valor bruto menos outro imposto"**.
2. Aparece o campo **"Imposto que sai da base"**. Escolha o imposto (por exemplo, **ISS**).
3. Salve.

**Exemplo (o seu caso):** nota de **R$ 10.000,00**, ISS de 5%.

| Imposto | Base | Alíquota | Valor |
|---|---|---|---|
| ISS | R$ 10.000,00 (bruto) | 5% | **R$ 500,00** |
| PIS | R$ 9.500,00 (bruto − ISS) | 0,65% | **R$ 61,75** |
| COFINS | R$ 9.500,00 (bruto − ISS) | 3% | **R$ 285,00** |
| CSLL | R$ 10.000,00 (bruto) | 1% | **R$ 100,00** |

> As alíquotas acima são só do teste. **Você informa a alíquota de cada fornecedor.** O sistema não confere a regra tributária: ele segue o que estiver na tributação.

**Regras do sistema**
- Pode descontar **qualquer imposto**, não só o ISS.
- O imposto descontado **precisa estar ativo na tributação do mesmo fornecedor**.
- Não aceita "círculo": se o PIS tira o ISS, o ISS não pode tirar o PIS.
- O **CSRF** continua sempre sobre o valor bruto. Para descontar outro imposto, use PIS, COFINS e CSLL separados.
- O valor descontado é o **ISS calculado na nota**, mesmo que fique abaixo do mínimo e não seja retido.
- Se a base do ISS for alterada à mão na nota, a base do PIS e da COFINS acompanha.
- **Se o imposto descontado não entrar na nota** (por exemplo, ISS inativado no fornecedor): a base vira o **valor bruto** e aparece um **aviso** na linha do imposto. A nota grava normalmente.
- Na tela da nota, o quadro "Cálculo dos impostos" mostra a explicação **"Valor bruto menos o ISS"** embaixo da base.

**Notas já registradas não mudam.** Cada nota guarda o cálculo do dia do registro. Uma nota antiga só é recalculada se alguém mudar o valor bruto, as deduções, a data de emissão ou uma base.

## 2. PIS, COFINS e CSLL separados

- O SQL 11 cadastra os três impostos, **sem alíquota**.
- O **CSRF continua** para quem já usa. Nada muda nos fornecedores atuais.
- Para um fornecedor passar a usar PIS, COFINS e CSLL: na tributação dele, **inative o CSRF** e **adicione os três** com as alíquotas certas. Faça isso fornecedor por fornecedor.
- **Relatórios e lista de notas:** INSS, IRRF, ISS e CSRF continuam sempre. PIS, COFINS e CSLL ganham coluna **só quando aparecem nas notas do período**. O Excel e o PDF seguem a mesma regra.
- A tela **"Dados para lançar no MV"** ganhou as linhas **Base do PIS**, **Base do COFINS** e **Base do CSLL**, logo depois da base do ISS. Elas só aparecem quando a nota tem esses impostos e entram no **"Copiar tudo"**. Nas outras notas, a tela fica como antes. O CSRF continua fora.

## 3. Diário: período ao abrir

- Ao abrir o Diário, o filtro vem com **"De" = dia 1º do mês** e **"Até" = hoje**.
- Os botões de atalho (Hoje, Este mês, Tudo) continuam.

## 4. Nota em atraso

**No registro da nota:**
- Nova marca **"Nota chegou em atraso"**, logo abaixo de Observações.
- Ao marcar, aparece o campo **"Data em que chegou"**, **obrigatório**.
- A data **não pode ser depois de hoje** nem **antes da data de emissão**.
- Pelo botão **Editar**, dá para ligar, desligar ou mudar a data. Ao desligar a marca, a data é apagada.
- A ficha da nota mostra **"Chegou em atraso: Sim, em dd/mm/aaaa"**.
- Notas antigas ficam como **"não chegou em atraso"**.

**Novo relatório "Notas em atraso"** (Relatórios):
- Mostra **só as notas marcadas**.
- Tem as **mesmas colunas do Relatório detalhado**, mais **"Chegou em"**.
- O período pode ser filtrado por **competência, emissão, atesto, vencimento ou data em que chegou**. Ele abre em "Data em que chegou".
- Ordem: pela data em que chegou.
- Baixa em **Excel** e **PDF**.

## Passo 1. Banco de dados (fora do horário de uso)

1. No painel do Supabase, abra **SQL Editor**.
2. Cole o conteúdo do arquivo **11_base_deduzida_e_nota_atraso.sql** e clique em **Run**.
3. O arquivo **só acrescenta 3 colunas vazias e 3 impostos**. Não apaga nem muda dados. Pode rodar de novo.
4. O resultado deve mostrar as 3 colunas e a lista de impostos com **PIS, COFINS e CSLL**.

> Depois deste SQL e **antes** de colar a função nova, o sistema antigo continua funcionando. PIS, COFINS e CSLL já aparecem na lista de impostos, mas a base nova só funciona com a função nova.

## Passo 2. Colar a função nova

1. Abra **Edge Functions** → **nf** → aba **Code**.
2. Apague o código antigo e cole o conteúdo do arquivo **index.ts**.
3. Confirme que **Verify JWT** está **desligado**. Clique em **Deploy**.

## Passo 3. Publicar a tela

Avise-me. Só publico o novo **index.html** quando você disser **"pode publicar"**. Quem estiver com o sistema aberto deve atualizar a página (Ctrl+F5).

> **Ordem:** SQL, depois função, depois tela. Se a tela entrar antes da função, a marca de atraso e a base nova **não são gravadas** (a função antiga ignora os campos novos).

## Para reverter

Cole de volta o **index.ts** da versão 2.4 e peça-me a tela anterior. As colunas e os impostos novos podem ficar no banco.
**Atenção:** a função antiga não conhece a base "valor bruto menos outro imposto". Nas notas novas desses fornecedores, ela **pede a base daquele imposto à mão** e não deixa gravar sem ela. Antes de voltar, troque a base desses impostos para outro tipo na tributação.

## Fora desta versão

- Campo para alterar à mão, na nota, a base do PIS, da COFINS e da CSLL (hoje só INSS, IRRF e ISS têm esse campo; a base deles aparece no quadro do cálculo).
- Importar por planilha a base "valor bruto menos outro imposto" e a marca de atraso.
