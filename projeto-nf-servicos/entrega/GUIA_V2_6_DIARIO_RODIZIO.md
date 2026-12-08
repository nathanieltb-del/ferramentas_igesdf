# Versão 2.6: Diário com revezamento (rodízio)

## O que muda

**Os processos do Diário passam a ser distribuídos em revezamento.** Recebe quem está **há mais tempo sem receber**, entre os marcados em "Quem recebe hoje".

- Quem volta de férias, folga ou recesso **entra na roda**. Não recebe os processos que "perdeu".
- Quem nunca recebeu (colaborador novo) recebe o próximo e depois segue a roda.
- A virada do mês **não zera** a roda.
- A contagem do mês continua no painel "Quem recebe hoje", **só para informação**.

### Exemplo: 6 colaboradores

| Situação | O que acontece |
|---|---|
| Todos presentes | Ana → Bruno → Carla → Davi → Eva → Fábio → Ana... |
| Natal: Ana, Bruno e Carla de recesso | só Davi → Eva → Fábio |
| Ano Novo: os grupos trocam | só Ana → Bruno → Carla |
| Todos de volta | primeiro Davi, Eva e Fábio (há mais tempo sem receber), depois a roda com os 6 |

**Antes (até a 2.5):** recebia quem tinha menos processos no mês. Quem voltava de férias recebia quase tudo até alcançar os colegas.

## Casos especiais

- **Troca manual:** o processo dado à mão conta como a vez da pessoa. Ela vai para o fim da roda.
  - Atenção: se a mesma pessoa receber **vários seguidos** à mão, a roda não desconta os processos a mais.
- **Trocar o colaborador de um processo já registrado:** conta como a vez de quem recebeu.
- **Processo excluído:** a vez volta para quem tinha recebido.
- **Rateio:** cada linha segue a roda (linha 1 para um, linha 2 para o próximo, e assim por diante).

## O que não muda

- A marcação "Quem recebe hoje" continua valendo **só na tela aberta**. Desmarque os ausentes cada vez que abrir o Diário.
- Nenhum dado antigo muda. Os processos já distribuídos continuam com as mesmas pessoas.

## Como publicar

**Não precisa de SQL.**

1. **Função:** cole `entrega/index.ts` na função `nf` do Supabase e clique em **Deploy**.
2. **Tela:** copie `entrega/index.html` e `entrega/sw.js` para a pasta `notas-fiscais-supabase/`.
3. Abra o sistema, aperte **Ctrl+Shift+R** e confira **"Versão 2.6"** no rodapé do menu.

## Como voltar atrás

Cole de volta o `index.ts` da versão 2.5 e publique a tela anterior. A regra antiga volta a valer. Como nada mudou no banco, não há outro passo.
