"""Essai complet des mises à jour sur un Android émulé, avec un faux GitHub local (voir .github/workflows/essai-maj.yml)."""
import http.server, json, re, subprocess, sys, threading, time, urllib.request
import websocket

PKG = 'com.woam.cops'
latest, bad = {}, []


def adb(*a, ok=True):
    r = subprocess.run(['adb', *a], capture_output=True, text=True)
    if ok and r.returncode:
        print('adb', a, r.stdout, r.stderr)
    return r.stdout.strip()


class GitHub(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory='apk', **k)

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path != '/latest.json':
            return super().do_GET()
        b = json.dumps(latest).encode()
        self.send_response(200)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)


threading.Thread(target=http.server.ThreadingHTTPServer(('0.0.0.0', 8000), GitHub).serve_forever, daemon=True).start()


def publish(code, name):
    latest.clear()
    latest.update(tag_name=f'build-{code}', assets=[dict(name='cops.apk', size=1000, browser_download_url=f'http://10.0.2.2:8000/{name}.apk')])


def js(code, tries=40):
    """Exécute du code dans la page du jeu."""
    err = None
    for _ in range(tries):
        try:
            pid = adb('shell', 'pidof', PKG, ok=False).split()[0]
            adb('forward', 'tcp:9222', f'localabstract:webview_devtools_remote_{pid}')
            pages = json.load(urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5))
            w = websocket.create_connection(pages[0]['webSocketDebuggerUrl'], timeout=20, suppress_origin=True)
            w.send(json.dumps(dict(id=1, method='Runtime.evaluate', params=dict(expression=code, returnByValue=True, awaitPromise=True))))
            while True:
                m = json.loads(w.recv())
                if m.get('id') == 1:
                    break
            w.close()
            r = m['result']
            return r['result'].get('value') if 'exceptionDetails' not in r else 'ERREUR ' + str(r['result'].get('description'))[:200]
        except Exception as e:
            err = e
            time.sleep(1)
    return f'pas de page : {err}'


def until(code, sec=60):
    t = time.time()
    v = None
    while time.time() - t < sec:
        v = js(code)
        if v and not str(v).startswith(('ERREUR', 'pas de')):
            return v
        time.sleep(1)
    return v


def start():
    adb('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')


def stop():
    adb('shell', 'am', 'force-stop', PKG)
    time.sleep(1)


def check(name, got, want):
    ok = want(got) if callable(want) else got == want
    print(('OK    ' if ok else 'ÉCHEC ') + name + ' : ' + str(got), flush=True)
    if not ok:
        bad.append(name)


def shot(name):
    adb('shell', 'screencap', '-p', '/sdcard/e.png')
    adb('pull', '/sdcard/e.png', f'ecran-{name}.png')


BOOT = "window.CopsBoot&&CopsBoot.booted&&window.G&&G.Updater&&/1\\.0\\./.test(G.$('verTxt').textContent)"
# numéro du jeu servi, marque du code exécuté, d'où il vient, version affichée au menu
WHERE = ("Promise.all([fetch('bundle.json').then(r=>r.json()),Capacitor.Plugins.Updater.getInfo()])"
         ".then(([o,i])=>[o.code,window.MARQUE||'-',i.downloaded?'téléchargé':'origine',i.versionName].join(' '))")
DATA = "[G.store.get('cops_name',''),G.store.get('cops_essai',0)].join(' ')"
BANNER = "G.$('updBanner').style.display==='flex'?G.$('btnUpd').textContent:''"


def find(code, name, sec=90):
    """Publie une version et attend que l'appli ait fini de la traiter. Sur données mobiles, l'appli demande d'abord."""
    publish(code, name)
    js("G.Updater.check(true)")
    want = f"G.Updater.state&&G.Updater.state.n==={code}&&"
    t = time.time()
    v = until(want + BANNER, sec)
    while v and re.search('CHARGER|%', str(v)) and time.time() - t < sec:
        js(f"{want}G.Updater.state.kind==='web'&&/CHARGER/.test(G.$('btnUpd').textContent)&&G.$('btnUpd').click()")
        time.sleep(2)
        v = js(BANNER)
    return f"{v} | {js('G.$(' + chr(39) + 'updTxt' + chr(39) + ').textContent')}"


FETCH = "Capacitor.Plugins.Updater.check().then(()=>Capacitor.Plugins.Updater.fetchWeb()).then(r=>r.state,e=>'refus : '+e.message)"

print('Android', adb('shell', 'getprop', 'ro.build.version.release'),
      '| WebView', re.findall(r'versionName=(\S+)', adb('shell', 'dumpsys', 'package', 'com.google.android.webview') + adb('shell', 'dumpsys', 'package', 'com.android.webview'))[:1])
adb('install', '-r', 'apk/A.apk')
publish(10, 'A')
t0 = time.time()
start()
until(BOOT, 120)
print(f'premier démarrage : {time.time() - t0:.0f} s')
check('1 jeu d\'origine', js(WHERE), '10 - origine 1.0.10')
js("G.store.set('cops_name','Testeur');G.store.set('cops_essai',777)")
shot('origine')

publish(11, 'E')
check('2 autre clé refusée', js(FETCH), lambda v: 'refus' in str(v) and 'signature' in str(v))
publish(11, 'F')
check('3 fichier modifié refusé', js(FETCH), lambda v: 'refus' in str(v))
check('3 rien de rangé', js("Capacitor.Plugins.Updater.check().then(r=>r.ready)"), False)

check('4 téléchargé sans installation', find(11, 'B'), lambda v: v.startswith('RELANCER | Version 1.0.11 prête'))
shot('prete')
check('4 toujours l\'ancien jeu en attendant', js(WHERE), '10 - origine 1.0.10')
stop()
start()
until(BOOT)
check('5 nouveau jeu au lancement suivant', js(WHERE), '11 B téléchargé 1.0.11')
check('5 réglages conservés', js(DATA), 'Testeur 777')
check('5 modèles et textures lus', js("!!(G.models.fort&&G.models.car&&G.models.tank)"), True)
shot('nouveau')

check('6 jeu cassé : téléchargé', find(12, 'C'), lambda v: v.startswith('RELANCER'))
t0 = time.time()
js("G.$('btnUpd').click()")
time.sleep(3)
until(BOOT + "&&!window.MARQUE")
check(f'6 retour au jeu d\'origine en {time.time() - t0:.0f} s', js(WHERE), '10 - origine 1.0.10')
check('6 réglages conservés', js(DATA), 'Testeur 777')
check('6 version cassée plus reprise ainsi', find(12, 'C'), lambda v: v.startswith('INSTALLER') and '1.0.12' in v)
stop()
start()
until(BOOT)
check('6 relance normale', js(WHERE), '10 - origine 1.0.10')

check('7 partie Android plus récente : installation classique', find(13, 'D'), lambda v: v.startswith('INSTALLER') and '1.0.13' in v)

check('8 bouton RELANCER', find(14, 'G'), lambda v: v.startswith('RELANCER') and '1.0.14' in v)
js("G.$('btnUpd').click()")
time.sleep(3)
until(BOOT + "&&window.MARQUE==='G'")
check('8 appliqué tout de suite', js(WHERE), '14 G téléchargé 1.0.14')
check('8 réglages conservés', js(DATA), 'Testeur 777')

check('9 jeu muet : téléchargé', find(15, 'H'), lambda v: v.startswith('RELANCER') and '1.0.15' in v)
stop()
start()
until("window.MARQUE==='H'")
adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
time.sleep(2)
start()
check('9 premier essai sur la nouvelle version', until("window.MARQUE"), 'H')
t0 = time.time()
until("!window.MARQUE&&" + BOOT, 90)
check(f'9 pas de réponse : retour après {time.time() - t0:.0f} s', js(WHERE), '10 - origine 1.0.10')

publish(14, 'G')
js("Capacitor.Plugins.Updater.check()")
check('10 reprise de la version 14', js(FETCH), 'ready')
stop()
start()
until(BOOT)
check('10 version 14', js(WHERE), '14 G téléchargé 1.0.14')
js("CopsBoot.save();localStorage.clear()")
stop()
start()
until(BOOT)
check('10 mémoire effacée : copie de secours', js(DATA), 'Testeur 777')

adb('install', '-r', 'apk/Z.apk')
start()
until(BOOT)
check('11 installation classique par-dessus', js(WHERE), '20 - origine 1.0.20')
check('11 réglages conservés', js(DATA), 'Testeur 777')
adb('root', ok=False)
time.sleep(3)
adb('wait-for-device')
left = adb('shell', 'ls', f'/data/data/{PKG}/no_backup', ok=False).split()
check('11 anciens dossiers effacés', [x for x in left if x.startswith('www')], [])
print('\nRÉSULTAT :', 'TOUT EST BON' if not bad else 'ÉCHECS ' + str(bad))
sys.exit(bool(bad))
