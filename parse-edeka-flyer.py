"""
parse-edeka-flyer.py – Regionalprospekt der EDEKA Hessenring lesen
  python3 parse-edeka-flyer.py [datei.pdf]   →  edeka-prospekt-angebote.json

Quelle: Handzettel, den EDEKA Hahner (Künzell) offen als PDF anbietet; robots.txt erlaubt den Abruf. Ein Abruf je Lauf.
Verwendet werden nur die Seiten des Regionalprospekts (Fußzeile „53N_04"), nicht die hauseigenen Seiten des Marktes, und nur Text, keine Bilder.

Zuordnung Preis ↔ Produkt: nach Abstand auf der Seite, geprüft über den Grundpreis (500 g, 1 kg = 10,88 → 5,44).
Widerspricht der Grundpreis, wird das Angebot verworfen: lieber kein Preis als ein falscher.
Preise „mit Coupon!" werden dem Angebot als cardPrice mitgegeben, nie als normaler Preis.
"""
import datetime, json, os, re, sys
import numpy as np
import pdfplumber
from scipy.optimize import linear_sum_assignment

URL = "https://edeka-hahner.de/prospekt.pdf"
ZIEL = "edeka-prospekt-angebote.json"
UNIT={'g':.001,'kg':1,'ml':.001,'l':1,'liter':1,'cl':.01}
NOISE=re.compile(r'^(sparen|MEGA-?|PREISKRACHER|Preiskracher!?|Besonders gut,|weil aus eigener.*|\d\dN_\d\d|Öffnungszeiten.*|Mo\. bis Sa.*|Aus der|Heimat!|Einlösbar.*)$',re.I)
JUNK=re.compile(r'^(statt\b|Unsere Werbung|ohne Coupon|mit Coupon|UNSER TIPP|Gültig|ACHTUNG|FRISCH-GEFL|Coupon|Super-Preise)|Sofort-Rabatt|kaufen =|Feuerwerksartikel für mind|wünscht allen',re.I)
def words(page):
    p=page.dedupe_chars(tolerance=1.5,extra_attrs=('fontname',))
    r=p.extract_words(extra_attrs=['fontname','size'],keep_blank_chars=True,x_tolerance=2,y_tolerance=2)
    H=page.height;W=page.width
    return [dict(t=x['text'].strip(),x0=x['x0'],x1=x['x1'],y0=x['top'],y1=x['bottom'],f=x['fontname'].split('+')[-1],s=x['size'],up=x['upright']if 'upright'in x else True) for x in r if x['text'].strip() and -5<x['x0']<W and x['size']>5.5]
def prices(ws):
    big=[dict(w) for w in ws if w['s']>=27 and re.fullmatch(r'[\d.,\-]+',w['t'])]; out=[];used=set()
    for a in big:   # weit gesperrte Cent-Ziffern („7 7") zusammenfügen
        for b in big:
            if a is not b and a.get('t') and re.fullmatch(r'\d',a['t']) and re.fullmatch(r'\d',b['t']) and abs(a['s']-b['s'])<1 and abs(a['y0']-b['y0'])<2 and 0<b['x0']-a['x1']<a['s']*.12: a['t']+=b['t'];a['x1']=b['x1'];b['t']='-'
    for i,w in enumerate(big):
        if re.fullmatch(r'\d{1,3}[.,]\d\d',w['t']): out.append(dict(p=float(w['t'].replace(',','.')),**{k:w[k] for k in('x0','x1','y0','y1','s')}));used.add(i)
    for i,w in enumerate(big):
        if i in used or not re.fullmatch(r'\d{1,3}\.?',w['t']): continue
        # Euro-Ziffer, Punkt und kleinere Cent-Ziffern einzeln gesetzt
        c=[(j,v) for j,v in enumerate(big) if j!=i and j not in used and re.fullmatch(r'\.?\d\d',v['t']) and v['s']<w['s']*.85 and -w['s']*.2<v['x0']-w['x1']<w['s']*.45 and abs(v['y0']-w['y0'])<w['s']*.5]
        if c:
            j,v=min(c,key=lambda q:q[1]['x0']-w['x1']); used|={i,j}; out.append(dict(p=float(w['t'].strip('.')+'.'+v['t'].strip('.')),x0=w['x0'],x1=v['x1'],y0=min(w['y0'],v['y0']),y1=max(w['y1'],v['y1']),s=w['s']))
    ueber=lambda p,re_: any(re.match(re_,w['t'],re.I) and w['s']>=9 and min(p['x1'],w['x1'])-max(p['x0'],w['x0'])>0 and -5<p['y0']-w['y0']<45 for w in ws)
    for p in out: p['mit']=ueber(p,r'mit Coupon'); p['ohne']=ueber(p,r'ohne Coupon')
    return out
def lines(ws):
    ws=[w for w in ws if w['s']<27 and not NOISE.match(w['t'])]; ws.sort(key=lambda w:(round(w['y1']/3),w['x0'])); L=[]
    for w in sorted(ws,key=lambda w:w['x0']):
        for l in L:
            if abs(l['y1']-w['y1'])<3 and -1<w['x0']-l['x1']<max(5,w['s']*.45): l['t']+=' '+w['t'];l['x1']=w['x1'];l['y0']=min(l['y0'],w['y0']);l['s']=max(l['s'],w['s']);l['h']|=('Head'in w['f']);break
        else: L.append(dict(w,h='Head'in w['f']))
    return sorted(L,key=lambda l:l['y0'])
def groups(L):
    G=[]
    for l in L:
        best=None
        for g in G:
            e=g[-1]; gap=l['y0']-e['y1']
            if not -3<gap<16: continue
            al=min(abs(l['x1']-e['x1']),abs(l['x0']-e['x0']))
            if al>4 or min(l['x1'],e['x1'])-max(l['x0'],e['x0'])<0: continue
            head=l['h'] and l['s']>=14
            if head and not(e['h']) and not re.search(r'(oder|und|,)$',e['t']): continue   # neue Überschrift = neues Angebot
            if best is None or al<best[0]: best=(al,g)
        if best: best[1].append(l)
        else: G.append([l])
    # Kleingedrucktes ohne Überschrift an die nächste Gruppe darüber
    return G
def info(g):
    t=' '.join(l['t'] for l in g); t=re.sub(r'mit Coupon: ?\([^)]*\),?','',t); name=' '.join(l['t'] for l in g if l['h'] and l['s']>=11.5)
    name=re.sub(r'\s*statt \d+[.,]\d\d','',name); name=re.sub(r'(\w)- (?=[a-zäöüß])(?!oder|und)',r'\1',name)
    b=re.search(r'\(?\s*1 ?(kg|Liter|l)\s*=\s*([\d.,]+-?)(?:\s*(?:–|-|/)\s*([\d.,]+-?))?',t)
    base=None
    if b:
        n=lambda x:float(re.sub(r'[.,]-?$','',x).replace(',','.').rstrip('-')) if x else None
        try: base=(n(b[2]),n(b[3]))
        except ValueError: pass
    q=[]
    for m in re.finditer(r'(?:(\d+) ?x ?)?(\d+(?:[.,]\d+)?) ?-?(kg|g|ml|cl|Liter|l)\b(?! ?=)',t):
        if m[2]=='1' and re.match(r'\s*=',t[m.end():]): continue
        q.append(int(m[1] or 1)*float(m[2].replace(',','.'))*UNIT[m[3].lower()])
    return dict(t=t,name=name,base=base,q=q,x0=min(l['x0'] for l in g),x1=max(l['x1'] for l in g),y0=g[0]['y0'],y1=max(l['y1'] for l in g))
def check(i,p):
    """True = Grundpreis passt, False = widerspricht, None = nicht prüfbar"""
    if not i['base']: return None
    if i['base'][0] and abs(i['base'][0]-p)<.005: return True   # je kg bzw. je Liter verkauft
    if not i['q']: return None
    for b in i['base']:
        if b:
            for q in i['q']:
                if abs(p-b*q)<=max(.011,.006*q+.006): return True
    return False
def page(pg):
    ws=words(pg); alle=prices(ws); P=[p for p in alle if not p['mit']];   # Coupon-Preise nie als normalen Preis nehmen
    G=[info(g) for g in groups(lines(ws))]; O=[g for g in G if re.search(r'[A-Za-zÄÖÜäöü]{3}',g['name']) and not JUNK.search(g['name'])]; S=[g for g in G if g not in O and (g['base'] or g['q'])]
    # lose Teile (Grundpreis, Menge) der Überschrift direkt darüber oder daneben zuschlagen
    for s in S:
        c=[(abs(s['x1']-o['x1'])+abs(s['y0']-o['y1'])*1.2,o) for o in O if -40<s['y0']-o['y1']<60 and min(s['x1'],o['x1'])-max(s['x0'],o['x0'])>-60]
        if c:
            d,o=min(c,key=lambda x:x[0])
            if d<130: o['t']+=' '+s['t']; o['q']+=s['q']; o['base']=o['base'] or s['base']; o['y1']=max(o['y1'],min(s['y1'],o['y1']+40))
    if not P or not O: return [],P,O
    C=np.full((len(P),len(O)),900.)
    for a,p in enumerate(P):
        for b,o in enumerate(O):
            dx=max(0,o['x0']-p['x1'],p['x0']-o['x1']); dy=p['y0']-o['y1']; below=o['y0']>p['y1']-5; dy=dy if dy>0 else max(0,o['y0']-p['y1'])*2.5+(130 if below else 0)
            d=dx*1.6+dy
            k=check(o,p['p']); d+= -60 if k else (90 if k is False else 0)
            C[a,b]=d
    r,c=linear_sum_assignment(np.hstack([C,np.full((len(P),len(P)),230.)])); out=[]   # lieber kein Name als ein falscher
    for a,b in zip(r,c):
        if b<len(O) and check(O[b],P[a]['p']) is not False: out.append(dict(name=O[b]['name'],p=P[a],q=O[b]['q'],base=O[b]['base'],price=P[a]['p'],ok=check(O[b],P[a]['p']),cost=round(C[a,b]),text=O[b]['t'],px=round(P[a]['x0']),py=round(P[a]['y0'])))
    ra={a for a,b in zip(r,c) if b<len(O) and check(O[b],P[a]['p']) is not False}; rb={b for a,b in zip(r,c) if a in ra}
    for d,a,b in sorted((C[a,b]-(200 if check(O[b],P[a]['p']) else 0),a,b) for a in range(len(P)) for b in range(len(O))):   # Übriggebliebene: etwas weiter weg erlaubt
        if a in ra or b in rb or d>330 or check(O[b],P[a]['p']) is False: continue
        ra.add(a);rb.add(b);out.append(dict(name=O[b]['name'],p=P[a],q=O[b]['q'],base=O[b]['base'],price=P[a]['p'],ok=check(O[b],P[a]['p']),cost=round(C[a,b]),text=O[b]['t'],px=round(P[a]['x0']),py=round(P[a]['y0'])))
    for x in out:  # „statt 3.49"
        st=[w for w in ws if (m:=re.search(r'statt ?(\d+[.,]\d\d)',w['t'])) and abs(w['x0']-x['px'])<45 and -45<x['py']-w['y0']<45]
        x['old']=float(re.search(r'statt ?(\d+[.,]\d\d)',st[0]['t'])[1].replace(',','.')) if st else None
    text=re.sub(r'\s+',' ',pg.dedupe_chars(tolerance=1.5,extra_attrs=('fontname',)).extract_text() or '')
    for c in (p for p in alle if p['mit']):   # Coupon-Preis gehört zum nächsten Preis „ohne Coupon"; beide müssen im Coupon-Text stehen
        n=[x for x in out if x['p']['ohne'] and x['price']>c['p'] and not x.get('coupon') and abs(x['p']['y0']-c['y0'])<90]
        n.sort(key=lambda x:max(0,c['x0']-x['p']['x1'],x['p']['x0']-c['x1']))
        if n and all(f"{v:.2f}" in text for v in (c['p'],n[0]['price'])): n[0]['coupon']=c['p']
    return sorted(out,key=lambda x:(x['py'],x['px'])),P,O

MONATE='Januar Februar März April Mai Juni Juli August September Oktober November Dezember'.split()
def gueltig(text):
    """„Gültig von Montag, 28. Dezember 2026 bis Samstag, 2. Januar 2027" → (von, bis)"""
    m=re.search(r'Gültig von \w+, ?(\d+)\. ?(\w+) (\d{4}) bis \w+, ?(\d+)\. ?(\w+) (\d{4})',re.sub(r'\s+',' ',text))
    if not m or m[2] not in MONATE or m[5] not in MONATE: return None
    v,b=(datetime.date(int(y),MONATE.index(mo)+1,int(d)) for d,mo,y in (m.groups()[:3],m.groups()[3:]))
    return (v.isoformat(),b.isoformat()) if 0<=(b-v).days<=13 else None
def menge(x):
    """Packung, auf die sich der Preis bezieht, z. B. „500 g\""""
    if x['base'] and x['base'][0] and abs(x['base'][0]-x['price'])<.005: return '1 kg' if re.search(r'1 ?kg ?=',x['text']) else '1 Liter'
    t=re.sub(r'\(.*?\)|1 ?(?:kg|Liter) ?= ?[\d.,]+','',x['text']); L=[]
    for m in re.finditer(r'(?:(\d+) ?x ?)?(\d+(?:[.,]\d+)?) ?-?(kg|g|ml|cl|Liter|l)\b',t):
        L.append(((int(m[1]) if m[1] else 1)*float(m[2].replace(',','.'))*UNIT[m[3].lower()],f"{m[1]+' x ' if m[1] else ''}{m[2].replace('.',',')} {m[3]}"))
    if x['ok'] and x['base']:
        for b in x['base']:
            for q,n in L:
                if b and abs(x['price']-b*q)<=max(.011,.006*q+.006): return n
    return L[0][1] if L else ''
def titel(x):
    n=re.sub(r'\s+',' ',x['name']).strip()
    n=re.sub(r'^(Aus der Käse-Bedienungsabteilung:|FANG- ?FRISCH( aus der Fischtheke!)?|SB-FISCH|FRISCH-GEFLÜGEL|oder)\s+','',n)
    n=re.sub(r'(\w)- (?=[A-ZÄÖÜ])(?=\w+)',r'\1-',n); n=n.replace('‘','’').rstrip('*').strip(' ,')
    m=menge(x); return f'{n}, {m}' if m else n
def angebote(pdf):
    seiten=[(n,pg,pg.extract_text() or '') for n,pg in enumerate(pdf.pages,1)]
    zeit=next((g for g in (gueltig(pg.dedupe_chars(tolerance=1.5,extra_attrs=('fontname',)).extract_text() or '') for _,pg,_ in seiten) if g),None)
    if not zeit: raise SystemExit('✗ Gültigkeit nicht gefunden, nichts übernommen')
    jetzt=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z'); euro=lambda v:f'{v:.2f} €'.replace('.',','); out=[]
    start=next((n for n,_,roh in seiten if re.search(r'\b\d\dN_\d\d',roh)),None)
    if not start or not any('Hessenring' in roh for _,_,roh in seiten): raise SystemExit('✗ Regionalprospekt der EDEKA Hessenring nicht gefunden, nichts übernommen')
    for n,pg,roh in seiten:
        if n<start: continue   # davor stehen die hauseigenen Seiten des Marktes
        for x in page(pg)[0]:
            old=x['old'] if x['old'] and x['old']>x['price'] else None
            out.append(dict(store='EDEKA',storeId='edeka',title=titel(x),url='https://www.edeka.de/angebote/',image=None,price=euro(x['price']),oldPrice=euro(old) if old else None,oldPriceType=None,
                discountPercent=round((1-x['price']/old)*100) if old else None,validFrom=zeit[0],validUntil=zeit[1],scrapedAt=jetzt,branch='hessenring',plz=None,preisRegional=True,geprueft=x['ok'] is True,
                **({} if old else dict(ohneAltpreis=True)),**(dict(cardPrice=euro(x['coupon']),cardLabel='EDEKA Coupon') if x.get('coupon') else {})))
    return out
def main():
    pfad=sys.argv[1] if len(sys.argv)>1 else 'edeka-prospekt.pdf'
    if len(sys.argv)<2:
        import requests
        r=requests.get(URL,timeout=90,headers={'User-Agent':'FoCoSm-Preisleser (privat; +https://github.com/PaddyAlaba)'}); r.raise_for_status()
        if not r.content.startswith(b'%PDF'): raise SystemExit('✗ Keine PDF-Datei erhalten')
        open(pfad,'wb').write(r.content)
    with pdfplumber.open(pfad) as pdf: L=angebote(pdf)
    if len(L)<40: raise SystemExit(f'✗ Nur {len(L)} Angebote erkannt: Aufbau geändert? Alte Datei bleibt.')
    neu=ZIEL+'.neu'; open(neu,'w',encoding='utf-8').write(json.dumps(L,ensure_ascii=False,indent=1)+'\n'); os.replace(neu,ZIEL)
    print(f"✅ {len(L)} EDEKA-Angebote ({L[0]['validFrom']} bis {L[0]['validUntil']}), {sum(o['geprueft'] for o in L)} über den Grundpreis geprüft, {sum('cardPrice' in o for o in L)} mit Coupon → {ZIEL}")
if __name__=='__main__': main()
