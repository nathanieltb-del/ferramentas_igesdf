# Monta build/index.html (produção) e build/index_teste.html a partir de fonte/index_base.html (fonte própria do Supabase).
import sys, os, json
AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.join(AQUI, '..')
VERSAO = json.load(open(os.path.join(AQUI, 'versao.json'), encoding='utf-8'))
src = open(os.path.join(AQUI, 'index_base.html'), encoding='utf-8').read()
mapa_tela = open(os.path.join(AQUI, 'mapa_tela.js'), encoding='utf-8').read()
painel_tela = open(os.path.join(AQUI, 'painel_tela.js'), encoding='utf-8').read()
presenca_tela = open(os.path.join(AQUI, 'presenca_tela.js'), encoding='utf-8').read()
assert src.count('/*%%MAPA_TELA%%*/') == 1 and src.count('/*%%PAINEL_TELA%%*/') == 1 and src.count('/*%%PRESENCA_TELA%%*/') == 1
src = src.replace('/*%%MAPA_TELA%%*/', mapa_tela).replace('/*%%PAINEL_TELA%%*/', painel_tela).replace('/*%%PRESENCA_TELA%%*/', presenca_tela)

def monta(endereco, padrao, conectar, teste=False):
    s = src
    s = s.replace('%%VERSAO%%', VERSAO['numero']).replace('%%DATA_VERSAO%%', VERSAO['data'])
    for marca in ('%%ENDERECO%%', '%%PADRAO%%'):
        assert s.count(marca) == 1, marca
    s = s.replace('%%ENDERECO%%', endereco).replace('%%PADRAO%%', padrao)
    csp_antigo = "connect-src https://script.google.com https://script.googleusercontent.com;"
    assert s.count(csp_antigo) == 1
    s = s.replace(csp_antigo, "connect-src " + conectar + ";")
    if teste:   # só na versão de teste: deixa os testes automáticos chamarem a consulta de avisos na hora
        fim = s.rindex('})();\n</script>')   # dentro da função que envolve tudo
        s = s[:fim] + "window.__teste = { consultarAvisos: () => consultarAvisos(), avisos: () => AVISOS, pushLigar: p => pushLigar(p), pushDesligar: () => pushDesligar(), push: () => PUSH };\n" + s[fim:]
    return s

endereco = sys.argv[1] if len(sys.argv) > 1 else 'https://gstkfryfsfyglunvamkc.supabase.co/functions/v1/nf'
padrao_prod = r"/^https:\/\/[a-z0-9]{10,30}\.supabase\.co\/functions\/v1\/[\w-]+\/?$/"
saida = os.path.join(RAIZ, 'build') + '/'
os.makedirs(saida, exist_ok=True)
prod = monta(endereco, padrao_prod, "https://*.supabase.co")
open(saida + 'index.html', 'w', encoding='utf-8').write(prod)
open(saida + 'index_teste.html', 'w', encoding='utf-8').write(monta('http://127.0.0.1:8000/', r"/^http:\/\/127\.0\.0\.1:8000\/$/", "http://127.0.0.1:8000", True))
import shutil
shutil.copyfile(os.path.join(AQUI, 'sw.js'), saida + 'sw.js')
for bad in ('script.google', 'Apps Script', 'googleusercontent', '/exec'):
    if bad in prod: print('ATENÇÃO: sobrou "%s" no index.html' % bad)
print('index.html e index_teste.html gerados em', os.path.abspath(saida))
