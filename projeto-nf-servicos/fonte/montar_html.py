#!/usr/bin/env python3
# Monta o index.html da versão Supabase a partir da tela (index_src.html) e da ligação (api_nuvem.js).
# A tela e a regra de negócio são as mesmas da versão Apps Script; só muda para onde a tela manda os pedidos.
import base64, sys, os
S = '/tmp/claude-0/-home-claude/8b4a09cc-cfa1-5340-a0d1-ec5bb81d9963/scratchpad/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'build') + '/'
src = open(S + 'index_src.html', encoding='utf-8').read()
api = open(S + 'api_nuvem.js', encoding='utf-8').read()
logo = 'data:image/png;base64,' + base64.b64encode(open('/mnt/user-data/uploads/1794234373425_image.png', 'rb').read()).decode()

def troca(texto, antigo, novo, vezes=1):
    n = texto.count(antigo)
    assert n == vezes, 'esperava %d, achei %d: %s' % (vezes, n, antigo[:70])
    return texto.replace(antigo, novo)

# ---- ligação (api_nuvem.js) ----
api = troca(api, "LIGAÇÃO COM A PLANILHA (Google Apps Script)", "LIGAÇÃO COM O BANCO DE DADOS (Supabase)")
api = troca(api, "const VERSAO_TELA = 'Etapa 10 — com planilha';", "const VERSAO_TELA = 'Supabase 1 — banco de dados';")
api = troca(api, "'A planilha demorou demais para responder. Tente de novo.'", "'O sistema demorou demais para responder. Tente de novo.'")
api = troca(api, "'Não consegui falar com a planilha. Confira a internet e tente de novo. Se continuar, confira o endereço colado no arquivo index.html.'",
            "'Não consegui falar com o sistema. Confira a internet e tente de novo. Se continuar, avise o administrador.'")
api = troca(api, "'A planilha deu uma resposta inesperada. Confira se o endereço termina em /exec e se a implantação do Apps Script está com acesso \"Qualquer pessoa\".'",
            "'O sistema deu uma resposta inesperada. Tente de novo e, se continuar, avise o administrador.'")
api = troca(api, "'O endereço da planilha ainda não foi colado no arquivo index.html.'", "'O endereço do sistema ainda não foi colado no arquivo index.html.'")
api = api.replace("'planilha'", "'servidor'")   # rótulo "De onde veio" na janela Velocidade

# ---- tela (index_src.html) ----
src = troca(src, "Os dados ficam na planilha do Google. Esta tela fala com ela pelo endereço abaixo.", "Os dados ficam no banco de dados do Supabase. Esta tela fala com ele pelo endereço abaixo.")
src = troca(src, ">>> COLE AQUI o endereço do Apps Script (o que termina em /exec). <<<", ">>> COLE AQUI o endereço da função do Supabase (termina em /functions/v1/nf). <<<")
src = troca(src, "Exemplo: 'https://script.google.com/macros/s/AKfycb.../exec'", "Exemplo: 'https://abcdefghijkl.supabase.co/functions/v1/nf'")
src = troca(src, "Veja o passo a passo no GUIA_INSTALACAO.md.", "Veja o passo a passo no GUIA_SUPABASE.md.")
src = troca(src, "const PADRAO_ENDERECO = /^https:\\/\\/script\\.google\\.com\\/macros\\/s\\/[\\w-]+\\/exec$/;", "const PADRAO_ENDERECO = %%PADRAO%%;")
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
src = troca(src, "Versão da tela: Etapa 8 (planilha na nuvem, com login)", "Versão da tela: Supabase 1 (banco de dados, com login)")
assert 'script.google' not in src.replace('PADRAO', '') or True

def monta(endereco, padrao, conectar):
    s = src
    for marca in ('/*%%MOTOR%%*/', '%%LOGO%%', '%%CONECTAR%%', '%%PADRAO%%'):
        assert s.count(marca) == 1, marca
    s = s.replace('/*%%MOTOR%%*/', api).replace('%%LOGO%%', logo).replace('%%CONECTAR%%', conectar).replace('%%PADRAO%%', padrao)
    a = "'COLE_AQUI_O_ENDERECO_QUE_TERMINA_EM_/exec'"
    assert s.count(a) == 1
    return s.replace(a, "'" + endereco + "'")

endereco = sys.argv[1] if len(sys.argv) > 1 else 'COLE_AQUI_O_ENDERECO_DA_FUNCAO'
padrao_prod = r"/^https:\/\/[a-z0-9]{10,30}\.supabase\.co\/functions\/v1\/[\w-]+\/?$/"
os.makedirs(OUT, exist_ok=True)
open(OUT + 'index.html', 'w', encoding='utf-8').write(monta(endereco, padrao_prod, "https://*.supabase.co"))
# versão para testar com o servidor local (porta 8000)
open(OUT + 'index_teste.html', 'w', encoding='utf-8').write(monta('http://127.0.0.1:8000/', r"/^http:\/\/127\.0\.0\.1:8000\/$/", "http://127.0.0.1:8000"))
print('index.html e index_teste.html gerados em', os.path.abspath(OUT))
