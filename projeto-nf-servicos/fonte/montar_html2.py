#!/usr/bin/env python3
# Monta o index.html da versão Supabase a partir da tela ATUAL do Google (notas-fiscais/index.html).
# A tela e as regras são as mesmas; só muda para onde a tela manda os pedidos e alguns textos.
# Uso: python3 montar_html2.py [endereco_da_funcao]
import sys, os
RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ORIGEM = sys.argv[2] if len(sys.argv) > 2 else '/home/claude/ferramentas_igesdf/notas-fiscais/index.html'
src = open(ORIGEM, encoding='utf-8').read()

def troca(texto, antigo, novo, vezes=1):
    n = texto.count(antigo)
    assert n == vezes, 'esperava %d, achei %d: %s' % (vezes, n, antigo[:80])
    return texto.replace(antigo, novo)

def troca_re(texto, padrao, novo):
    import re
    achados = re.findall(padrao, texto)
    assert len(achados) == 1, 'esperava 1, achei %d: %s' % (len(achados), padrao[:80])
    return re.sub(padrao, lambda m: novo, texto)

src = troca(src, "Versão da tela: Etapa 8 (planilha na nuvem, com login)", "Versão da tela: Supabase 2 (banco de dados, com login e importação)")
src = troca(src, "Os dados ficam na planilha do Google. Esta tela fala com ela pelo endereço abaixo.", "Os dados ficam no banco de dados do Supabase. Esta tela fala com ele pelo endereço abaixo.")
src = troca(src, ">>> COLE AQUI o endereço do Apps Script (o que termina em /exec). <<<", ">>> COLE AQUI o endereço da função do Supabase (termina em /functions/v1/nf). <<<")
src = troca(src, "Exemplo: 'https://script.google.com/macros/s/AKfycb.../exec'", "Exemplo: 'https://abcdefghijkl.supabase.co/functions/v1/nf'")
src = troca(src, "Veja o passo a passo no GUIA_INSTALACAO.md.", "Veja o passo a passo no GUIA_SUPABASE.md.") if "Veja o passo a passo no GUIA_INSTALACAO.md." in src else src
src = troca_re(src, r"const ENDERECO_DO_SISTEMA = '[^']*';", "const ENDERECO_DO_SISTEMA = '%%ENDERECO%%';")
src = troca(src, "const PADRAO_ENDERECO = /^https:\\/\\/script\\.google\\.com\\/macros\\/s\\/[\\w-]+\\/exec$/;", "const PADRAO_ENDERECO = %%PADRAO%%;")
src = troca(src, "LIGAÇÃO COM A PLANILHA (Google Apps Script)", "LIGAÇÃO COM O BANCO DE DADOS (Supabase)")
src = troca(src, "const VERSAO_TELA = 'Etapa 13 — menus sem espera';", "const VERSAO_TELA = 'Supabase 2 — banco de dados';")
src = troca(src, "'A planilha demorou demais para responder. Tente de novo.'", "'O sistema demorou demais para responder. Tente de novo.'")
src = troca(src, "'Não consegui falar com a planilha. Confira a internet e tente de novo. Se continuar, confira o endereço colado no arquivo index.html.'",
            "'Não consegui falar com o sistema. Confira a internet e tente de novo. Se continuar, avise o administrador.'")
src = troca(src, "'A planilha deu uma resposta inesperada. Confira se o endereço termina em /exec e se a implantação do Apps Script está com acesso \"Qualquer pessoa\".'",
            "'O sistema deu uma resposta inesperada. Tente de novo e, se continuar, avise o administrador.'")
src = troca(src, "'O endereço da planilha ainda não foi colado no arquivo index.html.'", "'O endereço do sistema ainda não foi colado no arquivo index.html.'")
src = src.replace("'planilha'", "'servidor'")   # rótulo "De onde veio" na janela Velocidade (as aspas simples evitam mexer em textos)
src = troca(src, "// Uma viagem ao Google.", "// Uma viagem ao servidor.")
src = troca(src, "MENOS VIAGENS AO GOOGLE", "MENOS VIAGENS AO SERVIDOR")
src = troca(src, "Cada ida ao Google custa mais de 1 segundo, mesmo sem ler nada.", "Cada ida ao servidor custa tempo, mesmo sem ler nada.")
src = troca(src, "'Falta ligar à planilha'", "'Falta ligar ao banco de dados'")
src = troca(src, "'O endereço do Apps Script ainda não foi colado no sistema.'", "'O endereço da função do Supabase ainda não foi colado no sistema.'")
src = troca(src, "h('li', { texto: 'Cole, entre as aspas, o endereço que termina em /exec.' })", "h('li', { texto: 'Cole, entre as aspas, o endereço que termina em /functions/v1/nf.' })")
src = troca(src, "'Envios para a planilha'", "'Envios para o sistema'")
src = troca(src, "'Só no Google'", "'Só no servidor'")
src = troca(src, "'Google sozinho (sem a planilha), 1ª vez'", "'Servidor sozinho (sem o banco), 1ª vez'")
src = troca(src, "'Google sozinho (sem a planilha), 2ª vez'", "'Servidor sozinho (sem o banco), 2ª vez'")
src = troca(src, "'  (no Google: '", "'  (no servidor: '")
src = troca(src, "'A 1ª linha é o tempo que o Google leva só para responder. \"No Google\" é o tempo que o sistema gastou trabalhando; o resto da conta é a viagem pela internet.'",
            "'A 1ª linha é o tempo que o servidor leva só para responder. \"No servidor\" é o tempo que o sistema gastou trabalhando; o resto da conta é a viagem pela internet.'")
src = troca(src, "quanto tempo o Google trabalhou por dia", "quanto tempo o servidor trabalhou por dia")
src = troca(src, "'Tempo que o Google gastou trabalhando para o sistema em cada dia. Não inclui a viagem pela internet. A conta é aproximada.'",
            "'Tempo que o servidor gastou trabalhando para o sistema em cada dia. Não inclui a viagem pela internet.'")
i = src.index("'Referência: 90 minutos por dia")
j = src.index("' })", i)
src = src[:i] + "'Use esta tabela para ver se algum tipo de pedido está lento: compare a coluna \"Mais lento\" com os demais dias.'" + src[j + 1:]
src = troca(src, "'Tempo de trabalho', '% da referência', 'Mais lento'", "'Tempo de trabalho', 'Mais lento'")
src = troca(src, "            h('td', { texto: (d.segundos / ref * 100).toFixed(1).replace('.', ',') + '%' }),\n", "")
# importação: textos que falavam da planilha do Google
src = troca(src, "janelaConfirmar('Gravar os dados na planilha?',", "janelaConfirmar('Gravar os dados no sistema?',")
src = troca(src, "Para desfazer depois, é preciso inativar os registros um a um nas telas do sistema. Enquanto o sistema grava, outras pessoas podem ver \"sistema ocupado\" por alguns instantes. Em planilhas grandes, isso pode levar alguns minutos: não feche esta tela.",
            "Tudo entra de uma vez só: se algo falhar, nada é gravado. Para desfazer depois, é preciso inativar os registros um a um nas telas do sistema. Enquanto o sistema grava, outras pessoas podem ver \"sistema ocupado\" por alguns instantes. Em planilhas grandes, isso pode levar alguns segundos: não feche esta tela.")
src = troca(src, "'Não recebi a resposta da planilha. A gravação PODE ter terminado mesmo assim. Não envie de novo agora: espere 2 minutos, escolha o mesmo arquivo e confira. Se tudo aparecer como \"já existe\", a gravação terminou.'",
            "'Não recebi a resposta do sistema. A gravação PODE ter terminado mesmo assim. Não envie de novo agora: espere 1 minuto, escolha o mesmo arquivo e confira. Se tudo aparecer como \"já existe\", a gravação terminou. Se nada aparecer como \"já existe\", nada foi gravado.'")

src = troca(src, "Não recebi a resposta da planilha. Nada foi gravado pela conferência.", "Não recebi a resposta do sistema. Nada foi gravado pela conferência.")
src = troca(src, "texto: 'Gravar na planilha…'", "texto: 'Gravar no sistema…'")
src = troca(src, "Em planilhas grandes isso pode levar 1 ou 2 minutos. Não feche esta tela.", "Em planilhas grandes isso pode levar alguns segundos. Não feche esta tela.")

# ---- tela de Backup (só do Supabase) ----
tela_backup = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'backup_tela.js'), encoding='utf-8').read()
src = troca(src, "/* =====================================================================\n   IMPORTAR PLANILHA (só o administrador)", tela_backup + "/* =====================================================================\n   IMPORTAR PLANILHA (só o administrador)")
src = troca(src, "{ rota: 'uso', nome: 'Uso do sistema', icone: 'relatorios', so: 'ADMIN' }]);", "{ rota: 'backup', nome: 'Backup', icone: 'backup', so: 'ADMIN' }, { rota: 'uso', nome: 'Uso do sistema', icone: 'relatorios', so: 'ADMIN' }]);")
src = troca(src, "  } else if (rota === 'uso') {", "  } else if (rota === 'backup') {\n    conteudo = MODO_LOCAL ? semPermissao() : (pode('ADMIN') ? telaBackup() : semPermissao());\n  } else if (rota === 'uso') {")
src = troca(src, "  importar: '<path d=\"M12 16V4", "  backup: '<path d=\"M12 4v12M7.5 11.5L12 16l4.5-4.5\"/><path d=\"M4 15v4a1 1 0 001 1h14a1 1 0 001-1v-4\"/>',\n  importar: '<path d=\"M12 16V4")

# Guarda a tela do Supabase como fonte própria (a partir daqui ela é editada direto, sem depender da tela do Google)
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'index_base.html'), 'w', encoding='utf-8').write(src)

def monta(endereco, padrao, conectar):
    s = src
    for marca in ('%%ENDERECO%%', '%%PADRAO%%'):
        assert s.count(marca) == 1, marca
    s = s.replace('%%ENDERECO%%', endereco).replace('%%PADRAO%%', padrao)
    csp_antigo = "connect-src https://script.google.com https://script.googleusercontent.com;"
    assert s.count(csp_antigo) == 1
    return s.replace(csp_antigo, "connect-src " + conectar + ";")

endereco = sys.argv[1] if len(sys.argv) > 1 else 'https://gstkfryfsfyglunvamkc.supabase.co/functions/v1/nf'
padrao_prod = r"/^https:\/\/[a-z0-9]{10,30}\.supabase\.co\/functions\/v1\/[\w-]+\/?$/"
saida = os.path.join(RAIZ, 'build') + '/'
os.makedirs(saida, exist_ok=True)
prod = monta(endereco, padrao_prod, "https://*.supabase.co")
open(saida + 'index.html', 'w', encoding='utf-8').write(prod)
open(saida + 'index_teste.html', 'w', encoding='utf-8').write(monta('http://127.0.0.1:8000/', r"/^http:\/\/127\.0\.0\.1:8000\/$/", "http://127.0.0.1:8000"))
for bad in ('script.google', 'Apps Script', 'googleusercontent', '/exec'):
    if bad in prod: print('ATENÇÃO: sobrou "%s" no index.html' % bad)
print('index.html e index_teste.html gerados em', os.path.abspath(saida))
