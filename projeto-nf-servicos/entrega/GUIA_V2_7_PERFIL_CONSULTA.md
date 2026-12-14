# Versão 2.7: perfil Consulta mais restrito

## O que muda

**O perfil Consulta passa a ver só o Dashboard, as Notas fiscais e os Relatórios.**

| Tela | Consulta (até a 2.6) | Consulta (2.7) |
|---|---|---|
| Dashboard | vê | vê |
| Notas fiscais (lista, detalhe e tela do MV) | vê | vê |
| Relatórios | vê | vê |
| Diário | vê | **não vê** |
| Mapa de processos | vê | **não vê** |
| Manutenção (cadastros e tributação) | vê | **não vê** |

- Os três menus somem para o Consulta.
- Se ele abrir o endereço direto (exemplo: `#/diario`), aparece **"Sem permissão"**.
- A função no Supabase também recusa esses dados para o Consulta: lista e contagem do Diário, processos e alertas do Mapa, cadastros e tributação.
- O Consulta **não recebe mais avisos**:
  - nem o aviso de processo novo do Diário;
  - nem os alertas de prazo do Mapa, mesmo que esteja como acompanhante de um processo.

## O que não muda

- Operador, Gestor e Administrador continuam com o mesmo acesso.
- Nenhum dado muda. Só muda quem pode ver.

## Antes de publicar

- Confira em **Usuários** quem tem perfil **Consulta**.
- Se alguém com esse perfil usa o Diário ou o Mapa no dia a dia, mude a pessoa para **Operador** antes de publicar.

## Como publicar

**Não precisa de SQL.**

1. **Função:** cole `entrega/index.ts` na função `nf` do Supabase e clique em **Deploy**.
2. **Tela:** copie `entrega/index.html` e `entrega/sw.js` para a pasta `notas-fiscais-supabase/`.
3. Abra o sistema, aperte **Ctrl+Shift+R** e confira **"Versão 2.7"** no rodapé do menu.
4. Entre com um usuário Consulta e confira: o menu mostra só Dashboard, Notas fiscais e Relatórios.

## Como voltar atrás

Cole de volta o `index.ts` da versão 2.6 e publique a tela anterior. Como nada mudou no banco, não há outro passo.
