import re, json
t = open('/tmp/c', encoding='utf-8', errors='ignore').read()
m = re.search(r'<script id="alquimia-app-state"[^>]*>(.*?)</script>', t, re.S)
if m:
    d = json.loads(m.group(1).replace('&q;', '"').replace('&a;', '&').replace('&l;', '<').replace('&g;', '>').replace('&s;', "'"))
    for k, v in d.items():
        if k.startswith('G.https://api.alquimiagranadashop.com/menu'):
            continue
        print('CLAVE', k[:300], '| cuerpo:', json.dumps(v, ensure_ascii=False)[:700])
