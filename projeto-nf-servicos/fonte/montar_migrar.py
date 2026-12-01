import sys, pathlib
base = pathlib.Path(__file__).resolve().parent
endereco = sys.argv[1] if len(sys.argv) > 1 else 'COLE_AQUI_O_ENDERECO_DA_FUNCAO'
teste = len(sys.argv) > 2 and sys.argv[2] == 'teste'
h = (base / 'migrar_fonte.html').read_text(encoding='utf-8')
plano = (base / 'migrar_plano.js').read_text(encoding='utf-8')
h = h.replace('%%PLANO%%', plano)
h = h.replace('%%CONECTAR%%', 'http://127.0.0.1:8000' if teste else 'https://*.supabase.co')
h = h.replace('%%ENDERECO%%', 'http://127.0.0.1:8000/' if teste else endereco)
out = base.parent / 'build' / ('migrar_teste.html' if teste else 'migrar.html')
out.write_text(h, encoding='utf-8')
print(out, len(h))
