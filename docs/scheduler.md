# Pianificazione della sync delle integrazioni

PERS-60 (27/10/2026). Sostituisce D7 di `docs/auth-design.md`: là ogni connessione aveva una sola
modalità (`interval` 15–1440 min allineato alla mezzanotte, da 1 a 6 orari a quarti d'ora, oppure
`manual`) e il cron batteva ai minuti `:07`, `:22`, `:37`, `:52`.

## Requisiti

- Orari **al minuto** (es. 06:43), con ritardo massimo di 1–2 minuti.
- **Più regole per connessione**, combinate: intervallo in una fascia oraria, orari specifici,
  giorni della settimana, giorni del mese, cron come opzione avanzata.
- **Anteprima** delle prossime esecuzioni nella timezone dell'utente e validazione chiara.
- **Preset** rapidi modificabili.
- Migrazione degli schedule D7 senza perdere scelte; default invariato: ogni 60 minuti.
- DST e cambio di timezone gestiti come in D7.

## Modello dati

`integration_connections.schedule` (jsonb) è `{ "rules": Rule[] }`. Le esecuzioni sono
l'**unione** dei minuti di tutte le regole; un minuto comune a due regole parte una volta sola.
`rules: []` è "solo manuale" (`next_sync_at = null`).

| `kind` | Campi | Esempio |
|---|---|---|
| `interval` | `everyMinutes` (15–1440), `from`, `until` (`HH:MM`, `until ≥ from`), `days` | ogni 30 min dalle 08:00 alle 19:00, lun–ven |
| `times` | `times` (1–96 orari `HH:MM`), `days` | 06:43 e 21:05, tutti i giorni |
| `cron` | `expression` (5 campi: minuto ora giorno-mese mese giorno-settimana) | `30 18 * * 6,0` |

`days`: `{kind: "every"}`, `{kind: "weekdays", weekdays: [1..7]}` (ISO, 1 = lunedì) oppure
`{kind: "monthDays", monthDays: [1..31, -1]}` (`-1` = ultimo giorno del mese). Un giorno 31 in un
mese di 30 giorni non parte, come in cron: per "fine mese" si usa `-1`.

Il cron accetta `*`, liste, intervalli, passi (`*/20`, `8-18/2`, `5/20`) e i nomi inglesi di mesi
e giorni; 0 e 7 sono domenica. Se giorno-mese e giorno-settimana sono entrambi ristretti basta uno
dei due (semantica Vixie cron). Niente `@daily`, `L`, `W`, `#`: parser proprio, nessuna dipendenza.

Massimo 8 regole per connessione. Lo schema zod (`syncScheduleSchema`) e le funzioni pure stanno in
`src/platform/integrations/schedule.ts`, senza `server-only`: l'editor le usa nel browser per
l'anteprima, il dispatcher sul server per il prossimo run. Un `check` SQL verifica solo che
`rules` sia un array.

### Limite anti-abuso: 15 minuti

Tra due esecuzioni della stessa connessione passano **almeno 15 minuti**, su tutte le regole
insieme e a cavallo della mezzanotte (max 96 esecuzioni al giorno).

- Ogni sync fa più chiamate al provider (Wallet: conti, poi i movimenti a pagine). L'API di Wallet
  non è ufficiale e non pubblica quote; 15 minuti è il minimo con cui D7 ha già girato senza 429.
- Il limite vale per tutti i provider: Trek è self-hosted, ma una regola uniforme è
  più semplice da spiegare e da verificare.
- Scartato un minimo più basso (5 min): guadagno reale nullo per dati finanziari che cambiano poche
  volte al giorno, rischio di blocco del token Wallet.

`scheduleProblems(schedule, today)` controlla l'unione dei minuti per i prossimi 400 giorni (copre
ogni combinazione di giorno della settimana e del mese) e rifiuta:

- `tooFrequent`: due esecuzioni a meno di 15 minuti, con i due orari nel messaggio;
- `neverRuns`: una regola che non parte mai in 4 anni (es. `0 7 30 2 *`).

Il server ripete la stessa validazione in `saveSchedule` (`invalid_schedule`). A runtime
`nextSyncAfterPass` non torna mai prima di 15 minuti dallo slot appena eseguito: copre i casi che
la validazione sul wall clock non vede (due slot che il cambio d'ora autunnale schiaccia nella
stessa ora).

## Calcolo delle esecuzioni

`nextSyncTimes(schedule, timeZone, after, n)` scorre i giorni civili nella timezone dell'utente
(dal giorno prima, per sicurezza sugli offset, fino a 4 anni avanti), calcola i minuti del giorno
di ogni regola, li converte in istanti con `wallClockIn` e restituisce i primi `n` strettamente
dopo `after`.

- **DST**: "07:00" resta 07:00 locale. Un orario nel buco primaverile (02:30 a Roma il 29/03)
  parte un'ora dopo (03:30); un orario dell'ora ripetuta in autunno parte una volta, alla prima
  occorrenza (risoluzione "compatible" di Temporal, come in D7).
- **Cambio timezone**: salvare le preferenze ricalcola `next_sync_at` di tutte le connessioni
  (`rescheduleConnections`), come in D7.
- I formatter `Intl.DateTimeFormat` di `src/platform/dates.ts` sono ora memorizzati per zona:
  l'anteprima risolve centinaia di orari a ogni modifica.

## Scheduler

- Nuovo tier **`minute`**: lo scheduler del worker lo mette in coda ogni minuto (fino a R1 era
  `cron/crontab` con supercronic, secondo 0). Il tier contiene `integrations-sync` e, da PERS-822,
  `instrument-prices` (che parte solo ai suoi orari). Sostituisce
  il tier `quarter`, che resta ammesso in `job_runs.tier` solo per le righe storiche.
- `JobDefinition.hasWork()`: prima di prendere il lock il tick chiede se c'è una connessione
  dovuta (`anyConnectionDue`, una lettura sull'indice `next_sync_at`). Se no, nessun lock e nessuna
  riga in `job_runs`: altrimenti 1.440 righe al giorno senza contenuto. "Run now" non lo chiede.
- Ritardo: una connessione dovuta alle 06:43 parte al tick delle 06:43:00, salvo una sync più
  lunga di un minuto ancora in corso: il tick dopo aspetta in coda la sua fine (un solo tick in
  attesa per tier).
- Dopo il run `next_sync_at = nextSyncAfterPass(schedule, tz, slot, now)`: il primo slot dopo
  `now`, mai entro 15 minuti dallo slot eseguito. Dopo un fermo dell'app parte un run, poi il
  prossimo slot futuro: nessun recupero a raffica.

## Worker e coda (R1)

Dal rilascio R1 nessun job gira nel processo web: li esegue `ledgerly-worker` (`apps/worker`, stessa
immagine, `node /app/worker.mjs`).

- **Scheduler**: a ogni minuto il worker legge `SCHEDULE` del registro (ora di Roma) e mette in coda
  i tier di quel minuto: `minute` sempre, `hourly` a :30, `daily` alle 12:00, `monthly` alle 00:05 del
  giorno 1. Gli stessi istanti del crontab di prima; un minuto in cui il worker è fermo non si
  recupera, come con cron.
- **Coda** `job_queue` su PostgreSQL: il worker prende un task alla volta con `FOR UPDATE SKIP
  LOCKED`, fino a 3 insieme. Ogni task ha una chiave: un solo task in attesa per chiave (un secondo
  uguale si unisce al primo) e nessun task parte mentre un altro della stessa chiave gira. Chiavi:
  `tier:<tier>`, `job:<nome>`, `after-sync`, `document-read:<id>`, `categorise:<utente>:…`,
  `connection:<id>`. Il lock `job:<nome>` resta sotto, come prima.
- **Cosa mette in coda il web**: "Run now", "Aggiorna ora" di una connessione e "Sincronizza ora"
  di un servizio d'investimento (il web risponde subito: l'esito è nella riga della connessione), la
  lettura di un documento caricato, il passaggio verso Trek dopo un giorno di ferie, la cascata delle
  categorie dopo una scelta, i primi flussi di un servizio appena collegato, i controlli dopo una
  sync fatta dal web. Le letture che danno un esito subito ("Riprova invio", la scelta dei conti, lo
  storico di nuovo, il ritorno dalla banca) restano nella richiesta.
- **Riavvio**: all'avvio il worker rimette in coda i task che un worker morto ha lasciato
  `running` (al terzo tentativo li abbandona, con un log) e chiude come `failed`/`orphaned` le righe
  `job_runs` e `sync_runs` ancora `running` iniziate prima del suo avvio.
- **Heartbeat** in `worker_heartbeats` ogni 30 secondi. L'health del web non ne dipende (lo dice
  soltanto); l'healthcheck del worker è `node /app/worker.mjs --health`.
- **Limiti condivisi** in `rate_limit_counters`: le richieste per token dell'API e di MCP (120 al
  minuto) e i tentativi di chiave degli investimenti (5 in 10 minuti), a finestra fissa che si apre
  con la prima richiesta. `housekeeping` cancella le finestre scadute.
- **Pool**: il worker è un processo suo, con il suo pool di connessioni (`PGAPPNAME=ledgerly-worker`).
- **Rollback**: `docs/design/rewrite-plan/r1-rollback.sql` (immagini `pre-r1`, compose di prima: il
  cron riparte e il web esegue di nuovo i job; le tabelle restano inutilizzate).

## Controlli dopo la sincronizzazione

PERS-157 (30/10/2026). I job che leggono i movimenti partono subito dopo la sync, non a un minuto
fisso. Il tick `hourly` si sposta da `:07` a `:30` e tiene solo i job che non seguono i movimenti.

| Job | Quando parte | Perché |
|---|---|---|
| `recurrences-refresh` | dopo la sync | legge solo i movimenti |
| `subscriptions-check` | dopo la sync e `daily` (12:00) | la data da sola cambia un addebito: `due` diventa `not_found` a fine periodo, e nasce il periodo nuovo |
| `budgets-alerts` | dopo la sync | legge solo i movimenti |
| `funds-deposits` | dopo la sync | legge solo i movimenti |
| `interests-accrual` | `hourly`, solo se una regola è dovuta (`hasWork`) | ogni regola matura alla sua ora sul saldo chiuso di ieri, con una sync Wallet propria |
| `documents-sweep` | `hourly` | riprende i documenti bloccati, con il lettore del loro tipo; non dipende dai movimenti |
| `instrument-prices` | `minute`, agli orari delle sue regole (`hasWork`, ora dell'istanza); default 11:30 e 23:30 | alle 23:30 le sedute UE e USA sono chiuse e la chiusura del giorno entra lo stesso giorno; alle 11:30 riprova prima di `investment-plans` (12:00). Una seduta aperta entra con il suo ultimo prezzo, che la corsa dopo la chiusura sostituisce con la chiusura; un giorno la cui barra Yahoo non ha ancora la chiusura (o non c'è) prende l'ultimo scambio noto. Orari impostabili da Admin › Server (sotto) |

`runAfterSync` (`src/platform/jobs/after-sync.ts`) parte una volta alla fine di ogni dispatch di
`integrations-sync`, dopo "Sync now" e dopo la sync di `interests-accrual`. Un job è **indietro**
se l'ultima sync che ha cambiato i movimenti è finita dopo il suo ultimo avvio riuscito.

- **Quale sync conta:** una riga `sync_runs` di kind `transactions` con `created`, `updated` o
  `removed` > 0, oppure fallita, perché una sync fallita può aver già scritto righe. Solo Wallet ha
  questo kind: eToro, Binance e Trek non attivano i controlli.
- **Doppi avvisi:** `notifyOnce` prende la chiave con un upsert atomico, quindi un avviso parte una
  volta per soglia e mese. Il lock `job:<nome>` impedisce due esecuzioni insieme.
- **Job occupato:** `runAfterSync` riprova per 60 secondi. Dopo l'attesa il job parte solo se è
  ancora indietro. Allo scadere registra `skipped`.
- **Fallimenti:** l'errore va in `job_runs` e agli admin via Gotify, e la sync resta riuscita. Un
  job fallito resta indietro, quindi si ripete al dispatch successivo anche senza movimenti nuovi.
  Un errore su un solo utente (`forEachUser`, `detail.failed`) qui conta come fallimento.
- **Modifiche senza sync:** una categoria cambiata, un movimento nascosto o un limite ridotto
  arrivano ai controlli con la prossima sync che cambia i movimenti. Scelta di Mattia.

`job_runs.tier` dice chi ha chiesto il run: `minute` dal dispatch, `manual` da "Sync now", `hourly`
da `interests-accrual`. La colonna "tier" di Settings › Integrazioni mostra `afterSync` come "Dopo
una sincronizzazione".

### Rollback

`docker tag ledgerly:pre-sync-dependents ledgerly:latest`,
`docker tag ledgerly-cron:pre-sync-dependents ledgerly-cron:latest`, poi
`docker compose up -d --no-build ledgerly ledgerly-cron`. Le due immagini vanno insieme. Non c'è
migrazione, e il dump `backups/ledgerly/pre-sync-dependents.dump` serve solo per un danno ai dati.

## Orari di `instrument-prices`

PERS-822 (02/12/2026). Gli orari del job dei prezzi si impostano da **Admin › Server › Job
pianificati**, nella colonna "Esecuzione" della riga del job, con lo stesso `ScheduleControl` delle
connessioni. Scelta: la tabella dei job è già il posto dove l'admin vede e avvia i job dell'istanza;
Investments è per persona, il job è uno per tutta l'istanza.

- **Dato**: le stesse regole `{rules: Rule[]}` delle connessioni, in `app_settings` con chiave
  `jobs.instrument_prices.schedule`. Nessuna riga (o una illeggibile) = default `times` 11:30 e
  23:30 ogni giorno, il comportamento di PERS-814. Nessuna migrazione.
- **Ora**: quella dell'istanza (`instanceDefaults().timeZone`, Roma se non scelta), sia per il
  calcolo sia per anteprima e "prossima esecuzione" nel dialog.
- **Validazione**: la stessa di `previewSchedule` (regola invalida, `neverRuns`, `tooFrequent` sotto
  i 15 minuti). Nessun limite giornaliero. "Solo manuale" (`rules: []`) è ammesso: il job parte
  solo da "Esegui adesso" e da un mercato nuovo in un portafoglio.
- **Esecuzione**: il job è nel tier `minute`. `hasWork` (`instrumentPricesDue`) cerca uno slot
  delle regole negli ultimi 15 minuti (estremo sinistro escluso) e lo dà dovuto se nessuna corsa
  `minute` o `hourly` è partita dopo lo slot. Così un tick che aspetta in coda dietro una sync lunga
  non perde lo slot, e lo slot parte una volta sola. Dopo un fermo più lungo di 15 minuti lo slot
  non si recupera, come con cron. Il gap minimo di 15 minuti lascia al massimo uno slot nella
  finestra. La riga `hourly` conta per il rilascio: un deploy subito dopo le 11:30 non rilegge.
- **API**: `GET /server/jobs` dà `schedule` (regole, zona, prossima esecuzione) per questo job e
  `null` per gli altri; `PUT /server/jobs/{name}/schedule` e `POST
  /server/jobs/{name}/schedule/preview` (admin), `404` per un job senza regole.

## Interfaccia

Aggiornata da PERS-158: un solo controllo (`ScheduleControl`) in Settings › Integrazioni, nel tab
Connessione di un servizio e in Ferie › Impostazioni. Ogni connessione usa la stessa riga
(`ConnectionRow`): stato, ultima sync, orario con "Cambia" e prossima sync, azioni.

Il dialog chiede una di quattro modalità; il dato salvato resta la lista di regole:

| Modalità | Regole salvate | Campi |
|---|---|---|
| Ripeti | 1 `interval` con 15, 30, 60, 120, 240, 360 o 720 minuti | intervallo, "Solo tra le" (fascia), giorni |
| A orari precisi | 1 `times` | orari al minuto, giorni |
| Solo manuale | `[]` | nessuno |
| Regole personalizzate | qualsiasi altra lista, cron compreso | l'editor per regole |

- `scheduleForm(schedule)` (`settings/integrations/schedule-form.ts`) sceglie la modalità all'apertura;
  `formRules` è il ritorno. Aprire e salvare senza modifiche produce lo stesso JSON. Una lista che non
  entra in una modalità semplice si apre sotto "Regole personalizzate", senza modifiche.
- **Giorni**: Ogni giorno, Lun–ven, Scegli i giorni (chip), Giorni del mese (griglia 1–31 + "Ultimo
  giorno").
- **Orari**: campo di testo a 24 ore, non `type="time"`, che mostrerebbe AM/PM secondo il browser.
  `normalizeTime` accetta `643`, `0643`, `6:43` e `6.43`.
- **Anteprima**: prossime 5 esecuzioni (3 su telefono) nella timezone dell'utente, a 24 ore e
  aggiornata a ogni modifica (`aria-live`). Con un errore mostra il motivo e Salva resta disabilitato.
- **"Usa il consigliato"** riempie il default della connessione (`recommendedSchedule`): ogni ora, o
  07:30 e 22:30 per i servizi di investimento. Nulla è salvato finché non si preme Salva.

i18n in `messages/{en,it}.json` (`settings.integrations.scheduleControl`). Il dialog entra in
`tests/e2e/a11y.spec.ts` due volte: manuale e con tre regole.

## Migrazione `0034_sync_scheduler_v2`

Converte gli schedule D7 nelle regole equivalenti, senza toccare `next_sync_at` (gli istanti non
cambiano):

| D7 | Regole |
|---|---|
| `{"mode":"interval","everyMinutes":N}` | `interval` ogni N dalle 00:00 alle 23:59, tutti i giorni |
| `{"mode":"times","times":[…]}` | `times` con gli stessi orari, tutti i giorni |
| `{"mode":"manual"}` | `[]` |

Poi cambia il default della colonna, sostituisce il `check` sulla modalità con quello su `rules`
e aggiunge `minute` ai tier di `job_runs`. `parseSyncSchedule` legge ancora la forma D7, quindi
anche un valore scritto da un'immagine precedente resta leggibile.

## Rollback

1. `docker tag ledgerly:pre-sync-scheduler-v2 ledgerly:latest` e
   `docker tag ledgerly-cron:pre-sync-scheduler-v2 ledgerly-cron:latest`, poi
   `docker compose up -d --no-build`. Le due immagini vanno insieme: la vecchia app non conosce il
   tier `minute`, il vecchio cron chiama `quarter`.
2. Ripristina gli schedule nel formato D7 (la vecchia immagine legge un valore sconosciuto come il
   default orario e il vecchio `check` rifiuterebbe le scritture):

   ```sql
   ALTER TABLE integration_connections DROP CONSTRAINT integration_connections_schedule_rules_ck;
   UPDATE integration_connections SET schedule = CASE
     WHEN schedule->'rules' = '[]'::jsonb THEN '{"mode":"manual"}'::jsonb
     WHEN schedule->'rules'->0->>'kind' = 'times' THEN jsonb_build_object('mode','times','times',schedule->'rules'->0->'times')
     ELSE '{"mode":"interval","everyMinutes":60}'::jsonb END;
   ALTER TABLE integration_connections ALTER COLUMN schedule SET DEFAULT '{"mode":"interval","everyMinutes":60}'::jsonb;
   ALTER TABLE integration_connections ADD CONSTRAINT integration_connections_schedule_mode_ck CHECK (schedule->>'mode' in ('interval','times','manual'));
   ```

   Orari non a quarti d'ora o più di 6 orari non sono validi in D7: vanno sistemati a mano dopo.
   In alternativa ripristina il dump `backups/ledgerly/pre-sync-scheduler-v2.dump`.
3. Cancella la riga di 0034 da `drizzle.__drizzle_migrations` (la più recente): la vecchia immagine
   la ignora, ma senza cancellarla un nuovo deploy non riapplicherebbe la migrazione.
