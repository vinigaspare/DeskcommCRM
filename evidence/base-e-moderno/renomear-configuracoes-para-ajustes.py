import re, json, subprocess, sys
PT = [  # (regex, novo) — telas que mudaram de nome ou de área
 (r"Configurações › Empresa\b", "Ajustes › Organização"),
 (r"Configurações › Funis\b", "Ajustes › Etapas do funil"),
 (r"Configurações › Atendimento\b", "Ajustes › Distribuição de atendimento"),
 (r"Configurações › Avisos\b", "IA › Aviso no WhatsApp"),
 (r"Configurações › Canais\b", "Conversas › Conexões"),
 (r"Configurações › IA\b", "IA › Credenciais"),
 (r"Configurações ›", "Ajustes ›"),
]
ES = [
 (r"Configuraci[oó]n(?:es)? › Empresa\b", "Ajustes › Organización"),
 (r"Configuraci[oó]n(?:es)? › Embudos\b", "Ajustes › Etapas del embudo"),
 (r"Configuraci[oó]n(?:es)? › Atención\b", "Ajustes › Distribución de atención"),
 (r"Configuraci[oó]n(?:es)? › Avisos\b", "IA › Aviso en WhatsApp"),
 (r"Configuraci[oó]n(?:es)? › Canales\b", "Conversaciones › Conexiones"),
 (r"Configuraci[oó]n(?:es)? › IA\b", "IA › Credenciales"),
 (r"Configuraci[oó]n(?:es)? ›", "Ajustes ›"),
]
def mapear(texto, regras):
    for a,b in regras: texto = re.sub(a,b,texto)
    return texto
def eh_comentario(linha):
    t = linha.strip()
    return t.startswith(("//","*","/*","{/*"))
arquivos = subprocess.run("grep -rlE 'Configurações ›|Configuraci[oó]n(es)? ›' app components lib hooks scripts tests",shell=True,capture_output=True,text=True).stdout.split()
mudou = {}
for f in arquivos:
    if f.endswith(".json"):
        d = json.load(open(f)); nd = {}
        n = 0
        for k,v in d.items():
            k2 = mapear(k, PT)
            if k2 != k: n += 1
            nd[k2] = v
        if n:
            open(f,"w").write(json.dumps(nd,ensure_ascii=False,indent=2)+"\n"); mudou[f]=n
        continue
    eh_teste = f.startswith("tests/") or ".test." in f
    linhas = open(f).read().split("\n"); n = 0
    for i,l in enumerate(linhas):
        if "›" not in l: continue
        if not eh_teste and eh_comentario(l): continue
        l2 = mapear(mapear(l, PT), ES)
        if l2 != l: linhas[i] = l2; n += 1
    if n:
        open(f,"w").write("\n".join(linhas)); mudou[f]=n
for f,n in sorted(mudou.items()): print(n, f)
print("arquivos:", len(mudou), "linhas:", sum(mudou.values()))
