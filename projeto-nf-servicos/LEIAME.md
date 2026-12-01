# Sistema de Registro e Controle de Notas Fiscais de Serviços (IGESDF)

Versão em andamento: **2.4** (ainda não publicada). Última versão publicada: 2.3.

- `fonte/`: código-fonte. Rode `node fonte/montar.cjs`, `node fonte/montar_funcao.cjs` e `python3 fonte/montar_html3.py` para gerar `build/`.
- `entrega/`: arquivos prontos para publicar (SQL numerado, `index.ts`, `index.html`, `sw.js`) e os guias.
- `testes/`: testes (precisam de PostgreSQL local na porta 5544 e Playwright).
- Banco e função: Supabase, projeto `gstkfryfsfyglunvamkc`. A tela publicada fica em `notas-fiscais-supabase/` do repositório `ferramentas_igesdf`.
- Ordem ao publicar: SQL, depois `index.ts` (função `nf`), depois a tela.
- Regra: só publicar quando o responsável disser "pode publicar".
- Este repositório não guarda senhas nem chaves.
