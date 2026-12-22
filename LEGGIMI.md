# Dov'è la Jeep? · Guida Rapida per Federico & Alice

Web App (PWA) gratuita e leggerissima per condividere in tempo reale la posizione della vostra **Jeep Wrangler Sahara arancione** in centro storico tra **Federico (Android 120Hz)** e **Alice (iPhone)**.

Funziona al **100% gratis per sempre** usando **GitHub Pages** (per aprire l'app) e **Firebase Realtime Database — Piano Spark gratuito** (senza carta di credito e senza abbonamenti).

---

## Cosa c'è in questa cartella (`jeep-tracker/`)

- `index.html`, `styles.css`, `app.js`, `jeep3d.js` — l'applicazione completa in stile **Diorama 3D Vivo + Minimalismo Estremo solo icone** con una vera **Jeep Wrangler Sahara arancione in 3D** posata sulla via coi fari accesi sull'asfalto
- `vendor/` — motori grafici WebGL **MapLibre GL** e **Three.js** già inclusi in locale (zero chiavi API richieste, funzionano anche con cache offline)
- `manifest.webmanifest`, `sw.js`, `icons/` — supporto installazione come vera App nativa su Android e iPhone (inclusa `apple-touch-icon.png` 180×180 con la Jeep Wrangler Sahara arancione)
- `database.rules.json` — regole di sicurezza pronte da incollare su Firebase

---

## Passo 1 · Creare il Database gratuito su Firebase (5 minuti, una sola volta)

1. Vai su [https://console.firebase.google.com/](https://console.firebase.google.com/) con il tuo account Google e clicca **Crea un progetto** (o *Aggiungi progetto*).
2. Dai un nome qualsiasi (es. `jeep-wrangler-casa`), disattiva pure Google Analytics (non serve) e conferma.
3. Nel menu a sinistra apri **Creazione (Build) → Realtime Database** e clicca **Crea database**.
4. Scegli la posizione **Belgio (`europe-west1`)**, lascia pure *Modalità di blocco* e clicca **Abilita**.
5. Nella schermata che si apre vedrai in alto un indirizzo simile a:
   `https://jeep-wrangler-casa-default-rtdb.europe-west1.firebasedatabase.app`
   **Copia questo URL**: ti servirà nell'app!
6. Clicca sulla scheda **Regole** (in alto nel Realtime Database), cancella tutto il testo presente, incolla il contenuto del file **`database.rules.json`** incluso in questa cartella e premi **Pubblica**.

> **Perché queste regole sono sicure e comode?**
> Nessuno può leggere l'elenco delle stanze (`/stanze` è bloccato). Solo chi conosce la vostra **Chiave Segreta di famiglia** (lunga almeno 12 caratteri, es. `jeep-wrangler-fede-alice-9x4k`) può leggere o salvare i parcheggi, senza bisogno di login complicati che bloccherebbero l'invio automatico dal Bluetooth!

---

## Passo 2 · Pubblicare l'App gratis su GitHub Pages (3 minuti)

1. Accedi a [https://github.com](https://github.com) e crea un nuovo repository (pulsante **New**), ad esempio chiamato `jeep-tracker` (impostalo **Public** per usare GitHub Pages gratis — tanto né l'URL Firebase né la chiave segreta sono scritti nel codice!).
2. Carica nella radice del repository **tutti i file e le cartelle `icons/` e `vendor/`** contenuti dentro `jeep-tracker/` (`Add file → Upload files`, trascina tutto e clicca **Commit changes**).
3. Vai su **Settings** del repository → menu a sinistra **Pages**.
4. Sotto **Build and deployment → Branch**, seleziona **`main`** (cartella `/ (root)`) e clicca **Save**.
5. Dopo circa 60 secondi la vostra app sarà online all'indirizzo:
   `https://<tuo-username>.github.io/jeep-tracker/`

---

## Passo 3 · Collegare i telefoni di Federico e Alice (1 minuto)

### Sul telefono Android di Federico
1. Apri l'indirizzo GitHub Pages su **Chrome**.
2. Tocca il tondino **`⋯`** in alto a destra → **Collega Firebase**, incolla l'**URL Firebase** copiato al Passo 1, premi **Genera** per la chiave segreta (almeno 12 caratteri) e tocca **Collega Firebase**.
3. Tocca il menu di Chrome (**⋮** in alto a destra) → **Aggiungi a schermata Home** (o **Installa app**).
4. Dal menu **`⋯`** apri **Condividi con Alice** e tocca **Invia su WhatsApp / Condividi**!

### Sull'iPhone di Alice (Zero codici da copiare!)
1. Alice tocca il **link ricevuto su WhatsApp** e lo apre in **Safari**.
2. L'app si configura **da sola** con il database di famiglia e imposta già il profilo su **Alice** (il codice dopo `#cfg=` resta solo sul telefono e sparisce subito dalla barra indirizzi!).
3. In basso su Safari, Alice tocca il pulsante **Condividi** (quadrato con la freccia verso l'alto) → scorre in giù e tocca **Aggiungi alla schermata Home** → **Aggiungi**.
4. Sulla Home dell'iPhone comparirà l'icona della **Jeep Wrangler arancione**!

---

## Passo 4 · Salvataggio Automatico quando spegnete la Jeep (Bluetooth)

Non serve nemmeno tirare fuori il telefono dalla tasca o dalla borsa: appena spegnete il motore della Jeep e il Bluetooth dell'auto si scollega, il telefono salva il punto esatto!

> **Suggerimento d'oro**: aprite la scheda **Bluetooth Auto** direttamente dentro l'app! Troverete già pronti con il tasto **Copia** sia il vostro URL esatto sia il testo JSON personalizzato.

### A. Sull'iPhone di Alice (app nativa *Comandi Rapidi / Shortcuts*)
1. Apri l'app **Comandi Rapidi** su iPhone → tocca **Automazione** in basso → tocca **+** in alto a destra.
2. Scegli **Bluetooth**:
   - **Dispositivo**: seleziona il Bluetooth della Jeep (es. *Uconnect*).
   - Spunta **Si disconnette** (deseleziona *È connesso*).
   - Spunta **Esegui immediatamente** (così non chiede conferma a schermo spento!) e tocca **Avanti**.
3. Scegli **Nuova automazione vuota** e aggiungi queste **2 sole azioni**:
   - **Azione 1**: cerca **Ottieni posizione attuale** (tocca la freccina e imposta Precisione su *Migliore*).
   - **Azione 2**: cerca **Ottieni contenuto di URL**:
     - Incolla l'**URL POST Firebase** copiato dalla scheda *Bluetooth Auto* dell'app.
     - Tocca la freccina per aprire le opzioni → **Metodo**: `POST`, **Corpo richiesta**: `JSON`.
     - Aggiungi queste righe nel corpo JSON:
       - `lat` *(Testo)* → seleziona la variabile **Posizione attuale** → nella scheda dettagli scegli **Latitudine** *(anche se l'iPhone in italiano scrive la virgola es. `44,4949`, l'app la converte da sola!)*.
       - `lng` *(Testo)* → seleziona **Posizione attuale** → scegli **Longitudine**.
       - `acc` *(Testo, opzionale ma consigliato)* → seleziona **Posizione attuale** → scegli **Precisione** (per disegnare sulla mappa il raggio reale `± X m`).
       - `by` *(Testo)* → scrivi `Alice`
       - `source` *(Testo)* → scrivi `bluetooth`
4. Tocca **Fine**. Fatto!

*(Alternativa rapidissima per l'Azione 2 su iPhone: invece di compilare riga per riga, imposta Corpo richiesta su **File** o **Testo**, aggiungi l'header `Content-Type` = `application/json` e incolla direttamente il blocco JSON copiato dall'app sostituendo Latitudine e Longitudine con le variabili di Posizione attuale).*

### B. Sull'Android di Federico (con l'app gratuita *MacroDroid*)
1. Installa **MacroDroid** dal Google Play Store (la versione gratuita include fino a 5 macro, a te ne basta 1 sola!) e concedi il permesso alla Posizione *"Consenti sempre"*.
2. Tocca **Aggiungi Macro**:
   - **Attivatori (blocco rosso)**: *Connettività → Evento Bluetooth → Dispositivo disconnesso* → seleziona il viva voce Bluetooth della Jeep.
   - **Azioni (blocco blu)**:
     1. *Posizione → Forza aggiornamento posizione* (consigliato per avere il GPS freschissimo appena scendi).
     2. *Azioni MacroDroid → Attendi prima dell'azione successiva* → `3 secondi` (dà il tempo al GPS di agganciare i satelliti).
     3. *Web / Connettività → Richiesta HTTP*:
        - **Metodo richiesta**: `POST`
        - **URL**: incolla l'URL copiato dalla scheda *Bluetooth Auto* dell'app.
        - Nella scheda **Corpo contenuto (Content Body)** scegli `application/json` e incolla il JSON copiato dall'app:
          ```json
          {
            "lat": "[last_loc_lat]",
            "lng": "[last_loc_long]",
            "acc": "[last_loc_accuracy_horizontal]",
            "by": "Federico",
            "source": "bluetooth",
            "ts": { ".sv": "timestamp" }
          }
          ```
3. Dai il nome `Parcheggio Jeep` alla macro e salva!

---

## Guida rapida ai controlli minimali & Diorama 3D Wrangler Sahara

- **Diorama 3D a tutto schermo**: la vostra **Jeep Wrangler Sahara arancione** (passaruota in tinta arancione, calandra a 7 feritoie con contorni arancioni, cornici fari e inserto paraurti argento satinato, pedane laterali nere, cerchi in lega Sahara bicolore e fari LED accesi sull'asfalto) è posata direttamente tra i palazzi 3D della via!
  - **Tondino `F` / `A`** *(in alto a sinistra)*: scambia con un tocco tra il profilo di **Federico** e quello di **Alice**.
  - **Tondino `⋯`** *(in alto a destra)*: apre il menu a scomparsa con *Storico parcheggi*, *Affina posizione col dito*, *Tema Giorno/Notte*, *Audio Chiusura ON/OFF*, *Condividi con Alice*, *Automazione Bluetooth* e *Collega Firebase*.
  - **Tondino Mirino 3D** *(a destra)*: centra la Jeep e alterna tra vista panoramica dei tetti e **zoom ravvicinato 3D sulla Wrangler Sahara** (puoi anche toccare direttamente la Jeep 3D sulla strada!).
  - **Tondino Radar Bussola** *(a destra)*: apre la schermata nera AMOLED stile *AirTag Precision Finding* con freccia direzionale luminosa fino a **`ECCOLA QUI!`**.
  - **Capsula inferiore**:
    - Tocca la **via a sinistra** (*es. Via Sant'Isaia 27*) per leggere o modificare la **nota rapida** e il **promemoria orario** (*Lavaggio strade*, *ZTL*, *Disco orario*) o scaricare la **Sveglia calendario `.ics`**.
    - Tocca **`P`** per registrare il parcheggio col **Filtro GNSS Multi-Campione L1/L5** (scarto automatico dei rimbalzi sui muri dei vicoli + aggancio intelligente alla carreggiata *Smart Snap-to-Road*) accompagnato dal doppio *chirp* di chiusura e dal lampeggio delle 4 frecce sulla Jeep 3D!
    - Tocca **`↗` arancione** per avviare subito la navigazione a piedi su Apple Maps (iPhone) o Google Maps (Android).
- **Pulizia automatica**: appena lo storico supera i 25 parcheggi, l'app conserva automaticamente gli ultimi 20 cancellando i più vecchi, così il database gratuito Firebase resta leggerissimo per anni.
