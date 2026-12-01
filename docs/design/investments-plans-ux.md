# Piani di acquisto · redesign UX della scheda «Piani»

PERS-813, issue madre PERS-812 (01/12/2026). **Solo design**: nessun codice dell'app, nessun deploy. Implementazione:
Homelab Homeserver Dev, dopo l'OK di Mattia sulla direzione.

Input: `apps/web/src/modules/investments/ui/plans/*`, `messages/it.json` (`investments.plans`),
`packages/api-contract/src/investments/plan-schemas.ts`, `docs/design/investments-plans-whole-shares.md` §4, §7.
Versione esaminata: `main` @ `aa600108`.

Mockup (dati inventati): `docs/design/investments-plans-ux/mockups/*.html`. Stile: token di
`docs/design/investments-ux/mockups/style.css`.

| File | Contenuto |
|---|---|
| `00-attuale.html` | Pagina attuale ricostruita dal codice, con i problemi numerati |
| `a-01-piani.html` | Direzione A: piano scelto + esecuzioni (desktop e mobile nello stesso file) |
| `a-02-stati.html` | Direzione A: vuoto, piano da completare, prezzo mancante, pausa, concluso, errore |
| `a-03-rivedi.html` | Dialog «Rivedi e conferma» senza «Registra un versamento» |
| `b-01-timeline.html` | Direzione B: timeline unica delle esecuzioni |

**Limite**: la produzione richiede login e il DB non è accessibile a questo agente. L'analisi viene dal codice; il
mockup `00-attuale` ricostruisce la pagina con la stessa struttura di colonne e testi.

## 1. Problemi attuali

Ordine: impatto sull'utente.

| # | Problema | Dove | Come lo risolve la direzione A |
|---|---|---|---|
| P1 | Due tabelle una sopra l'altra: elenco piani (7 colonne) e esecuzioni. Il legame tra le due è solo il nome del piano in grassetto (`aria-current` → `font-semibold`). Non si capisce quale piano è aperto né che il nome è cliccabile | `plans-tab.tsx:69-77`, `plan-list.tsx:61-74` | Selettore a pillole in alto (un piano alla volta); il dettaglio del piano e le sue esecuzioni sono sotto, in un solo blocco |
| P2 | Il piano aperto cambia da solo: senza `?plan=` è «il primo con un'esecuzione aperta». L'utente non lo ha scelto | `plans-tab.tsx:25-32` | La regola resta, ma la pillola attiva la rende visibile; il contatore sulla pillola spiega perché |
| P3 | La colonna «Stato» mischia lo stato del piano (Attivo) con il conteggio delle esecuzioni («1 da confermare», «1 senza prezzo») | `plan-list.tsx:98-108` | Stato del piano = badge accanto al nome. Esecuzioni aperte = contatore sulla pillola + riga evidenziata in testa alla tabella |
| P4 | La colonna «Acquisto» contiene in una cella: righe per strumento, budget, resto, link ad Attività. Cella alta, numeri non allineati, non confrontabili tra righe | `plan-runs.tsx:45-86` | Colonne separate e allineate a destra: Acquisti (riassunto, dettaglio con `<details>`), Speso, Alla prossima |
| P5 | «Resto» senza spiegazione; il concetto di carry è centrale ma oscuro | `plan-list.tsx:97`, `columns.carry` | Stat «Resto per la prossima» con nota «Non speso finora, si aggiunge»; colonna «Alla prossima» nelle esecuzioni |
| P6 | «Movimento bancario» è una frase lunga («Collegato: 6 novembre 2026 · 291,98 € · DIRECTA SIM»); l'azione «Collega» è lontana, nella colonna comandi | `plan-runs.tsx:88-97` | Badge di stato (Collegato / Trovato) + data e importo brevi; «Collega» nella stessa riga |
| P7 | L'azione principale («Rivedi», `size="xs"`) ha lo stesso peso degli altri pulsanti, in fondo alla riga | `run-actions.tsx:108-131` | Esecuzione aperta in testa, riga evidenziata, pulsante primario «Rivedi e conferma» |
| P8 | Versamento manuale proposto in 2 punti («Registra un versamento»). Va rimosso con lo stage 2 di PERS-812 | `review-run.tsx:121-131`, `run-actions.tsx:22-80`, `reasons.negative_cash`, `noCash` | Testo nuovo: la liquidità arriva dai trasferimenti del conto di addebito; link «Apri {conto}» al posto del versamento |
| P9 | Storico senza limite e senza gerarchia: scartate e scadute pesano come le registrate | `plan-runs.tsx:131-144` | Sezione «Storico», righe scartate/scadute attenuate, prime 6 righe + «Mostra tutte le N esecuzioni» |
| P10 | Termini diversi per la stessa cosa: «esecuzione», «rata» (`linkOf`), «proposta»; «Da rivedere» vs «da confermare» | `messages/*.json` | Un termine: **esecuzione**. Stato `proposed` = «Da confermare» ovunque (badge, pillola, Da fare) |
| P11 | Mobile: le card del `DataTable` ripetono 4 campi etichettati per piano e 3 blocchi per esecuzione: pagina lunga, azione principale in fondo | `DataTable card: labelled` | Mobile: pillole scorrevoli, stat in griglia 2×2, esecuzioni come righe compatte con l'azione nella riga |

## 2. Due direzioni

| | A · Un piano alla volta (**raccomandata**) | B · Timeline unica |
|---|---|---|
| Struttura | Pillole dei piani → scheda del piano (importo, cadenza, prossima, resto, composizione) → esecuzioni del piano | Filtro Da fare / In arrivo / Storico → elenco delle esecuzioni di tutti i piani; elenco piani a lato |
| Pro | Ogni numero ha un contesto chiaro; stessa forma di Funds e Investments (dettaglio a schede); poco nuovo codice: riusa `Card`, `StatGrid`, composizione, `DataTable` | Azione sempre in alto, anche con molti piani |
| Contro | Con molti piani le pillole scorrono; azioni di piani diversi si vedono una per volta (il contatore sulla pillola lo compensa) | Perde la vista «come va questo piano» (resto, composizione); serve un endpoint nuovo per le esecuzioni di tutti i piani; doppione di «Da fare» della Home |
| Lavoro | Solo client + 1 campo del contratto (§6, passo 2) | Client + endpoint nuovo |

Raccomandazione: **A**. I piani sono pochi (1-3); «Da fare» della Home copre già la vista trasversale.

## 3. Direzione A · gerarchia e layout

Ordine verticale (stesso a tutte le larghezze):

1. **Selettore dei piani** (nascosto se c'è un solo piano) + «+ Nuovo piano» a destra.
   - Pillole = `Link` con `?plan=<id>` e `aria-current="page"` (stesso meccanismo di oggi, `page.href("plans", { plan })`),
     in un `<nav aria-label="Piani">`. Ordine: attivi, in pausa, conclusi (attenuati, «· concluso»).
   - Contatore: `toConfirm` (accento) se > 0, altrimenti `!` warn se `waitingPrice` > 0. Etichetta accessibile:
     «1 da confermare» / «1 senza prezzo».
   - Mobile: riga con `overflow-x: auto`; «Nuovo piano» va sotto, allineato a sinistra.
2. **Scheda del piano** (`Card`):
   - Header: nome (h2) + `StatusBadge` dello stato; sotto la cadenza (`scheduleText`) e inizio/fine. Azioni: «Modifica»
     (secondario) + `ActionMenu` (Pausa/Riprendi, Concludi il piano). Piano in pausa: «Riprendi» primario.
   - `StatGrid columns={…}` con 4 `Stat`: **Importo per esecuzione** (nota: commissione del piano), **Prossima
     esecuzione** (nota: «Proposta dopo la chiusura»), **Resto per la prossima** (`carry`, nota «Non speso finora, si
     aggiunge»), **Addebito da** (nome del conto da `debitAccountId`, nota «Per trovare il movimento bancario»; «Nessun
     conto» + link «Scegli un conto» che apre Modifica). Mobile: 2×2.
   - Composizione: barra + righe strumento / % con la grafica di `CompositionCard` (solo `PartsList` e barra, senza
     il titolo della card: va estratto o reso opzionale il titolo). Un solo strumento: niente barra, solo la riga.
3. **Esecuzioni** (`Card`, titolo «Esecuzioni», nota a destra «Le quote sono intere: il non speso passa alla prossima»):
   - Blocco «aperte» in testa (`pending`, `waiting_price`, `proposed`), sfondo `--sel`. Max 1 `proposed` per piano
     (design PERS-681 §4.3).
   - Riga di sezione «Storico», poi `recorded`, `skipped`, `expired`, dalla più recente. `skipped`/`expired` in testo
     `muted`.
   - Colonne desktop: Data · Stato · Acquisti · Speso (dx) · Alla prossima (dx) · Movimento bancario · comandi.
   - «Acquisti»: riassunto `TICKER quote` separato da « · » (righe `buy`); `<details>` per il dettaglio per riga
     (testi `line` / `lineNone` di oggi). Nessun acquisto: «Nessun acquisto».
   - «Movimento bancario»: `linked` → badge pos «✓ Collegato» + data e importo; trovato e non collegato → badge warn
     «Trovato» + data e importo, «Collega» nella colonna comandi; nessuno e registrata → «Nessun movimento trovato»
     (muted); altri stati → «—».
   - Comandi: `proposed` → «Rivedi e conferma» (primario) + «Scarta» (ghost); `pending`/`waiting_price` → «Scarta»;
     `recorded` → «Collega» se serve, altrimenti link «Attività».
   - Mostra le prime 6 esecuzioni; «Mostra tutte le N esecuzioni» espande (stato locale, nessuna chiamata nuova).
   - Mobile (`DataTable` card): riga 1 data + badge; riga 2 riassunto acquisti; riga 3 «Speso X · alla prossima Y»;
     riga 4 movimento + comando. Il pulsante primario è nella card, non in fondo alla pagina.

Accessibilità: pillole con focus visibile (`focus-ring`), target ≥ 32 px; il contatore non è solo colore (numero o `!`
con etichetta); `<details>` nativo per il dettaglio delle righe; badge sempre con testo.

## 4. Stati

| Stato | Cosa si vede | Mockup |
|---|---|---|
| Caricamento | `Loaded` come oggi (skeleton) | — |
| Errore di lettura | `Loaded` → `ErrorState` con «Riprova» | `a-02` |
| Vuoto | `EmptyState`: «Nessun piano di acquisto» + testo nuovo (§5) + «Nuovo piano» primario | `a-02` |
| Piano da completare (`amount` null) | Badge warn «Importo da inserire» accanto al nome; banner warn nella scheda «Il piano non ha un importo. Finché manca non nasce nessuna esecuzione.» + «Imposta importo» primario. Niente stat «Importo» | `a-02` |
| Da confermare (`proposed`) | Riga in testa evidenziata + «Rivedi e conferma»; contatore sulla pillola | `a-01` |
| Prezzo mancante (`waiting_price`) | Riga in testa, badge warn «Prezzo mancante», testo «{ticker}: chiusura non ancora disponibile. Nuovo tentativo domani.» + «Scarta» | `a-02` |
| In scadenza (`pending`) | Riga in testa, badge neutro «In attesa», «Scarta» | — |
| Liquidità insufficiente | Nel dialog: banner warn `role="alert"` con testo §5 + link «Apri {conto di addebito}» (se c'è il conto); «Conferma» disabilitato finché il server rifiuta | `a-03` |
| Piano cambiato in un'altra scheda (409) | Invariato (`review.changed`) | — |
| In pausa | Badge warn «In pausa»; banner nella scheda «In pausa: nessuna nuova esecuzione. Il resto di {carry} resta per quando riprendi.»; «Riprendi» primario | `a-02` |
| Concluso | Pillola attenuata; scheda in sola lettura, senza comandi; storico visibile | `a-02` |
| Nessuna esecuzione | «Nessuna esecuzione per ora: la prima arriva il {nextDueOn}.» | — |

## 5. Testi (`messages/it.json`, `investments.plans`; stessa modifica in `en.json`)

| Chiave | Oggi | Nuovo |
|---|---|---|
| `emptyDescription` | «… Ogni acquisto aspetta la tua conferma.» | «Un piano compra a quote intere a ogni scadenza, diviso in percentuali tra gli strumenti. Ogni acquisto aspetta la tua conferma. Il denaro arriva dai trasferimenti dei conti collegati.» |
| `runStates.proposed` | «Da rivedere» | «Da confermare» |
| `runStates.waiting_price` | «Senza prezzo» | «Prezzo mancante» |
| `runStates.pending` | «In scadenza» | «In attesa» |
| `reviewRun` | «Rivedi» | «Rivedi e conferma» |
| `linkOf` | «… della rata del {date}» | «… dell'esecuzione del {date}» |
| `runsTitle` | «Esecuzioni · {name}» | «Esecuzioni» (il piano è già nel titolo della scheda) |
| `noRuns` | «… la prima arriva alla sua data.» | «Nessuna esecuzione per ora: la prima arriva il {date}.» |
| `reasons.negative_cash` | «Liquidità insufficiente. Registra un versamento, poi confermala.» | «Liquidità insufficiente: registra o sincronizza il trasferimento dal conto di addebito, poi conferma.» |
| `noCash` | «… Registra un versamento, poi conferma.» | «**Liquidità insufficiente.** La liquidità del portafoglio arriva dai trasferimenti di {account}. Registra o sincronizza il trasferimento, poi conferma.» (senza conto: «… arriva dai trasferimenti dei conti collegati …») |
| `recordDeposit` | «Registra un versamento» | **rimossa**; nuova `openAccount`: «Apri {account}» |
| `review.submit` | «Conferma» | «Conferma {count, plural, one {# acquisto} other {# acquisti}}» |
| nuove | — | `columns.spent` «Speso», `columns.carryOut` «Alla prossima», `history` «Storico», `showAll` «Mostra tutte le {count} esecuzioni», `noPurchase` «Nessun acquisto», `debitNone` «Nessun movimento trovato», `debitBadge.linked` «Collegato», `debitBadge.found` «Trovato», `stats.amount` «Importo per esecuzione», `stats.next` «Prossima esecuzione», `stats.carry` «Resto per la prossima», `stats.debit` «Addebito da», `stats.carryNote` «Non speso finora, si aggiunge», `pausedNote` «In pausa: nessuna nuova esecuzione. Il resto di {carry} resta per quando riprendi.», `amountMissingNote` «Il piano non ha un importo. Finché manca non nasce nessuna esecuzione.», `picker` «Piani» |

Rimuovere anche: `columns.amount/schedule/next/carry/state` del vecchio elenco piani, se non più usate.

## 6. Modifiche per il Dev (ordine di implementazione)

1. **Testi** (§5) in `messages/it.json` e `messages/en.json`.
2. **Contratto**: aggiungere `spent: money().nullable()` all'esecuzione (`plan-schemas.ts`, run out) = somma di
   `lines[].spent` + commissioni, calcolata dal server (il client non somma: regola dei componenti piani). Null finché
   l'esecuzione non ha righe. Aggiornare `docs/api.md`/`openapi.json` come da processo del repo.
3. **`plans-tab.tsx`**: sostituire `Card` + `PlanList` con `PlanPicker` (nuovo, pillole `Link`) + `PlanCard` (nuovo).
   `chosenPlan` resta. Con un solo piano niente picker. Ordine pillole: `active`, `paused`, `ended`.
4. **`plan-card.tsx`** (nuovo, sostituisce `plan-list.tsx`): header con `StatusBadge` + «Modifica» + `PlanMenu`
   (togliere «Modifica» dal menu); `StatGrid` con 4 `Stat`; composizione (riuso della barra e di `PartsList` di
   `CompositionCard`); banner di «piano da completare» e «in pausa» (`Banner tone="warn"`). Il nome del conto di
   addebito viene da `accounts.listAccounts` (già usato in `plan-fields.tsx:253`).
5. **`plan-runs.tsx`**: ordinamento aperte → storico con riga di sezione; colonne di §3; `<details>` per le righe;
   stile attenuato per `skipped`/`expired`; limite 6 + «Mostra tutte». Il `DataTable` serve una riga di sezione o due
   tabelle (aperte / storico) nella stessa `Card`: preferire **due `DataTable`** senza nuova API del componente.
6. **`run-actions.tsx`**: «Rivedi e conferma» `size="sm"` primario; togliere il ramo `deposit` e
   `RecordOperationDialog` (coordinare con lo stage 2 di PERS-812, che rimuove i versamenti).
7. **`review-run.tsx`**: `NoCash` → banner con testo nuovo e link «Apri {conto}» a `/accounts/{debitAccountId}`;
   rimuovere `onDeposit`. «Conferma {n} acquisti».
8. **Test**: aggiornare `tests/e2e/investments/plans.spec.ts` (selettori `plans-table` → picker e card; stati) e
   `plan-words.test.ts` se cambiano le funzioni. Verifica a 375/768/1440, tema chiaro e scuro, navigazione da tastiera.

I passi 1-5 non dipendono dallo stage 2. I passi 6-7 vanno con lo stage 2 di PERS-812 (o subito dopo).

## 7. Decisioni prese senza conferma

- Nessun riquadro «Da confermare» trasversale in cima alla scheda: duplicava la riga della tabella; «Da fare» della
  Home e il contatore sulle pillole coprono il caso.
- Niente «quota per esecuzione» in € per strumento: richiederebbe un calcolo sul client o un campo nuovo; resta il %.
- Lo storico mostra 6 esecuzioni (circa sei mesi per un piano mensile).
