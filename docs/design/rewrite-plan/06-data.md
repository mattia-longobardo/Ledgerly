# 6. Dati

Indice del piano: [`../rewrite-plan.md`](../rewrite-plan.md).

Stesso PostgreSQL (`db/`, database `ledgerly`), stesso schema, stessa storia di migrazioni Drizzle (oggi `0000`…`0045`).
Nessun dato si sposta in un altro database. Le migrazioni restano in un posto solo: oggi `drizzle/`, da R0 `packages/domain`.
Le applica il container che serve l'API, all'avvio; il worker aspetta.

## 6.1 Migrazioni previste

**Nota del 16/11/2026 (H50).** `user_preferences.modules` (R5a) è il dato degli addon: quali moduli del core sono
attivi per l'utente. Rilascio: R5a (H52). Forma: **[DEV]** ([`13-plugins-addons.md`](13-plugins-addons.md)).

I nomi sono indicativi: il numero e il nome definitivi nascono con `npm run db:generate`.

| Rilascio | Migrazione | Tipo | Compatibile con l'immagine precedente |
|---|---|---|---|
| N1 | `integration_connections.instance_key text not null default ''`; `expires_at timestamptz` | Additiva | Sì: default per le righe esistenti |
| N1 | Chiave unica nuova `(user_id, provider, instance_key)`. La chiave vecchia `integration_connections_user_provider_uq` **resta** | Additiva (primo tempo) | Sì: l'immagine precedente usa `ON CONFLICT (user_id, provider)` (`src/platform/integrations/service.ts:149-152`), che funziona finché la chiave vecchia esiste |
| N1 | Tabella `plugins` (id, indirizzo, manifest, versione del contratto, stato, verificato). La riga nasce quando il core legge il manifest del plugin nominato dalla configurazione del server (H25): l'indirizzo è solo un dato di lettura, il segreto condiviso non si salva | Additiva | Sì |
| N1 | Tabella `plugin_user_credentials` (utente, plugin, valore cifrato, data di salvataggio, data del rifiuto del fornitore) con `on delete cascade` | Additiva | Sì |
| N1 | Tabella `plugin_activations` (utente, plugin, attivo, data di attivazione e di ultima disattivazione), chiave `(utente, plugin)`, `on delete cascade`: l'attivazione per utente di H25 | Additiva | Sì |
| N1 | Tabella `plugin_auth_states` (utente, plugin, impronta dello `state`, sessione, banca scelta, scadenza, uso), `on delete cascade`: lega il ritorno dal fornitore alla sessione che è partita | Additiva | Sì |
| N1 | `transactions.raw_text`, `counterparty_name`, `merchant_category_code`, `bank_transaction_code`, tutte nullable. Seconda migrazione di N1, con l'importazione dei movimenti | Additiva | Sì |
| N2 | `integration_connections.error_code`, `consecutive_failures int not null default 0`; `sync_runs.origin`, `error_code`, `http_status`, `app_version` | Additiva | Sì |
| N2 | Rimozione di `integration_connections_user_provider_uq` | Contrazione (secondo tempo) | Sì: l'immagine N1 usa già la chiave nuova. Non compatibile con l'immagine prima di N1: per questo è in un rilascio a parte |
| N2 | Dati: righe `running` di `sync_runs` e `job_runs` più vecchie di un'ora → `failed` con motivo `orphaned`; cancellazione delle righe di `sync_runs` oltre 30 giorni | Dati | Sì. Dump prima |
| N3 | `transactions.category_origin` (`user`, `provider`, `memory`, `model`, `table`, null), `category_confidence`, `category_model_version`; valore `manual` per l'origine del movimento | Additiva | Sì |
| N3 | Tabelle `category_memory` e `category_models`, per utente, `on delete cascade` | Additiva | Sì |
| N3 | Check `balance_entries_source_ck` allargato con la fonte `movement`: il saldo dopo un movimento a mano ([`12-account-modes.md`](12-account-modes.md) §12.8, punto 1) | Additiva (un check più largo, §6.2 regola 4) | Sì: il check accetta i valori vecchi. L'immagine precedente legge le righe nuove e non le aggiorna: `n3-rollback.sql` le cancella |
| N7.1 | `0059_source_settings`: tabelle `source_skipped_accounts` (utente, sorgente, id del conto della sorgente: conti esclusi ed eliminati, memoria del core) e `source_settings` (utente, sorgente, istanza, pianificazione, chiavi di impostazione dei cursori: ciò che «Scollega» tiene fino al ricollegamento), `on delete cascade`. Copia di `sync_jobs.cursor.skipped` in `source_skipped_accounts`; la chiave del cursore resta | Additiva + copia | Sì: l'immagine precedente non legge le tabelle nuove e legge ancora `cursor.skipped`. Un'esclusione o un'eliminazione fatta dopo il rilascio non arriva nel cursore: dopo un rollback quel conto torna alla lettura successiva |
| N3 | Categoria suggerita e codice del motivo (con i parametri) sul movimento, nullable. Nomi delle colonne: li sceglie lo sviluppatore | Additiva | Sì |
| N3.1 | Stato dell'invio sul movimento a mano (`da inviare`, `non inviato`, null), nullable. Il link esterno dopo l'invio usa `provider_links` | Additiva | Sì. Un movimento già inviato resta sulla sorgente |
| N3.1 | Corrispondenza «categoria della sorgente → categoria di Ledgerly», per utente e per sorgente, `on delete cascade`; categoria della sorgente sul movimento, nullable | Additiva | Sì |
| N3.1 | Dati: una riga di corrispondenza «aggiunta» per ogni categoria della sorgente di oggi; categoria della sorgente sui movimenti esistenti. Nessun numero cambia | Dati | Sì. Dump prima |
| N3 | Dati: `category_origin = 'provider'` per i movimenti con categoria; `'user'` dove `locally_edited` contiene la categoria | Dati | Sì. Dump prima |
| N4 | Campo IBAN del conto, nullable (decisione H39): `accounts.iban` (compatto, maiuscolo, check della forma) e `accounts.iban_from_source`. Indice parziale `accounts_user_iban_idx`. Regola «unico per utente tra i conti non archiviati» nel servizio, sotto un blocco per utente ([`04-now.md`](04-now.md) §4.6.1, punti 2-3). `integration_connections.iban_conflicts` (jsonb, id dei conti): l'avviso di un aggiornamento automatico. Migrazione `0056_account_iban` | Additiva | Sì: l'immagine precedente ignora i campi e non applica la regola |
| N4 | Dati del passaggio fatto (data, sorgente di partenza, ultimo giorno letto, modo di prima della regola di interessi) e coppie di giroconti scritte dal passaggio, con tipo e categoria di prima (decisione H40). **[DEV]** Colonne o tabella nuove; stato dei movimenti della banca dopo un annullamento (H41) | Additiva | Sì |
| N4 | Dati al rilascio: riempimento dell'IBAN dai valori di «IBAN o riferimento» (`accounts.reference`) che sono un IBAN valido (decisione H46). `accounts.reference` non cambia. Nessun numero cambia | Dati | Sì. Dump prima |
| N4 | Dati su richiesta dell'utente: `accounts.provider`, righe di `provider_links`, coppie di giroconti su tutto lo storico (H40). Cambiano numeri esistenti: eccezione X1 di [`03-releases.md`](03-releases.md) «N4» | Dati | Sì; annullabile dall'interfaccia. Con l'immagine precedente le coppie già scritte restano giroconti: **[DEV]** annullamento prima del rollback, oppure `n4-rollback.sql` |
| N5 | Nessuna | — | — |
| N6 | Tabelle `fund_contribution_sources` (fondo, `kind`, componenti, periodo, scadenze, tolleranza, conto, testo del beneficiario, importo, giorno, frequenza, validità) e `fund_fees` (fondo, `label`, `basis`, importo o percentuale, `period`, `source_id`, `component`, validità, nota) | Additiva | Sì |
| N6 | `fund_operations.source_id` (nullable), `fund_operations.fees_unknown` (default `false`) | Additiva | Sì |
| N6 | Check `fund_operations_source_ck` allargato con `rule` | Additiva (un check più largo: eccezione scritta, §6.2 regola 4) | Sì: il check accetta i valori vecchi |
| N6 | `funds.code` (nullable); default `'pension'` su `funds.type`; check `fund_operations_quarter_ck` e `reconciliation_links_quarter_ck` allargati da «1-4» a «1-12» per le sorgenti che contano per mese ([`11-standardization.md`](11-standardization.md) §11.2.7, punti 1 e 6) | Additiva (colonna nuova, default, check più larghi) | Sì: l'immagine precedente scrive sempre `type` e solo trimestri |
| N6 | Dati, Fideuram: 1 sorgente `bank_debit` dalla regola e dal piano; 2 righe `fund_fees`; copia dei 10 versamenti di `fund_deposits` in `fund_operations` (`classification = voluntary`, `origin_key = 'deposit:' + id`, stesso `transaction_id`). La migrazione fallisce se conteggio o somme sono diversi | Dati | Sì: `fund_deposits`, `fund_deposit_rules` e `funds.type` non sono toccati. Dump prima |
| N6 | Dati, Cometa: 1 sorgente `payroll` (lavoratore, datore, TFR; periodo `quarter`; scadenze e tolleranza dalla regola); righe `fund_fees` dalla regola e dalla tariffa. Operazioni importate, valutazioni lette, righe e file dei documenti: non toccati (H19) | Dati | Sì: `pension_rules` e `fund_fee_tariffs` non sono toccate |
| N6 | Dati, conto: `accounts.type` del conto di Fideuram da `investment` a `pension` (decisione ST-17) | Dati | Sì: l'immagine precedente accetta i due tipi |
| R0 | Nessuna | — | — |
| R1 | Tabelle `job_queue`, `worker_heartbeats`, `rate_limit_counters` | Additiva | Sì: l'immagine precedente non le usa |
| R2 | Tabella `idempotency_keys` (utente, chiave, rotta, risposta, scadenza); righe dei client OAuth `ledgerly-android` e `ledgerly-windows` | Additiva | Sì |
| R3, R4 | Nessuna | — | — |
| R5a | `user_preferences.modules`, stato del primo avvio; impostazioni di istanza (paese, valuta, fuso, formato dei numeri) | Additiva | Sì |
| R5a | Dati: righe di «Connections» del conto → abbonamenti (decisione ST-13). La tabella vecchia resta fino a R5f | Dati | Sì. Dump prima |
| R5b | Nessuna (fusione di modello di lettura e interfaccia; i dati dei fondi sono nel modello unico da N6) | — | — |
| R5c | timeoff: colonne di stato esterno generiche (`external_state`, `external_kind`, `external_fraction`) riempite da `trek_*`; connessioni Wallet e Trek marcate come connessioni di plugin | Additiva + dati | Sì: le colonne `trek_*` restano e restano aggiornate fino a R5f |
| R5d | Tabelle `instruments`, `instrument_listings`, `instrument_prices`; `investment_assets.instrument_id` nullable | Additiva | Sì |
| R5d, secondo passo | Tabelle `investment_plans` (conto, strumento, mercato, importo o quantità, frequenza, giorno, inizio, fine, conto di addebito, commissione, modo, stato) e `investment_plan_runs` (`plan_id`, `due_on`, stato, `operation_id`, prezzo usato; `unique (plan_id, due_on)`); `investment_operations.plan_run_id` nullable e unico | Additiva | Sì: tabelle nuove, vuote. Nessun dato dei fondi passa ai piani |
| R5e | Preferenze dei canali per evento; coda delle notifiche da leggere | Additiva | Sì |
| R5g | Time Off: tabella `leave_types`; monte per (anno, tipo); `leave_days.type_id` nullable; giorni non lavorativi personali. Dati: i tipi di oggi senza `sick` (4) → righe (H20); 36 righe di assenza → `type_id`; 1 riga di monte → 2 righe; 1 patrono → 1 riga | Additiva + dati | Sì: le colonne vecchie (`kind`, `vacation_days`, `rol_days`, patrono) restano e restano scritte fino a R5f. Dump prima |
| R5g | Payroll: configurazione del datore (mensilità extra, frequenza); campi extra della busta paga come coppie chiave-valore; tipi di busta `ordinary`, `extra`, `bonus`, `settlement` accanto ai valori vecchi. Dati: `thirteenth`, `fourteenth`, `fifteenth` → `extra` con il numero; valori fiscali italiani copiati nei campi extra | Additiva + dati | Sì: le colonne fiscali e i valori vecchi restano e restano scritti fino a R5f |
| R5g | Interests: conteggio dei giorni, ancora del periodo e finestra dell'accredito come colonne della regola, con i default di oggi | Additiva | Sì |
| N6 | Passo A4 (decisione ST-25, H24): cancellazione delle righe `documents` dei tipi `cometa_*` e dei loro file nell'archivio S3. Le colonne `fund_operations.document_id` e `position_snapshots.document_id` passano a `NULL` con la chiave esterna. Le operazioni e i valori già letti restano | Dati, irreversibile | **No**, per i documenti. Dump e copia dei file obbligatori, con prova di ripristino (§6.3). Passo separato, dopo la prova SN7, con OK di Mattia sul SHA |
| R5f | Rimozioni della revisione sulla standardizzazione. Da N6 (passo A3): `fund_deposits`, `fund_deposit_rules`, `fund_fee_tariffs`; colonne `funds.type`, `isin`, `debit_account_id`, `debit_day`, `ter`, `monthly_cents`, `deposit_fee_cents`, `receives_payroll`; colonne di commissione e `schedule` di `pension_rules`; colonne `fund_operations.document_id` e `position_snapshots.document_id`, valori `cometa_*` del tipo di documento. Da R5g: `leave_days.kind`, colonne fisse del monte, colonne del patrono, colonne fiscali di `payslips`, check sui tipi di assenza e sul mese delle assenze. Da R5a: tabella di «Connections» del conto. Da R2 e R5c: check con l'elenco dei valori sui vocabolari aperti (fonte festiva, fonte di cambio, tipi di sync ed entità, prodotti), sostituiti da un check di formato; check `currency = 'EUR'` degli abbonamenti | Contrazione | **No.** Dump obbligatorio. Stesse condizioni della riga seguente |
| R5f | Rimozioni: `user_preferences.default_range` (USR-5); `account_groups` e `accounts.group_id` (ACC-12); `sync_jobs.next_run_at`, kind `documents`, lettura dello schedule D7 (INTG-8); tier `quarter` (JOB-7); tipi `withdrawal` e `adjustment` dei pocket se senza righe (POC-4); colonne `trek_*` di timeoff (TOF-2); `investment_superseded_entries` e motivo `migration` se senza uso (INV-11) | Contrazione | **No.** Dump obbligatorio. Ogni rimozione parte solo dopo un rilascio stabile di chi l'ha resa inutile, e dopo una query di controllo «zero righe, zero usi» |

Migrazioni di N1 nel repo: `0049_plugin_runtime` (passo 1: tabelle dei plugin, `instance_key`, `expires_at`, chiave unica
nuova) e `0050_bank_raw_fields` (le quattro colonne grezze di `transactions`). Le tabelle dei plugin non sono nel barrel `src/platform/db/tables.ts`: si leggono con il query builder, e una
riga nel barrel aggiungerebbe una coppia di import reciproci alle liste note (M4).

Migrazioni di N2 nel repo: `0051_connection_status` (additiva: le colonne della tabella sopra, più
`plugins.unreachable_since` per la Diagnostica, dato richiesto dalla specifica UX §13 punto 8) e
`0052_connection_status_cleanup` (contrazione e dati: rimozione di `integration_connections_user_provider_uq`; codice
dei collegamenti dei plugin da `last_error` a `error_code`; righe `running` orfane; `sync_runs` a 30 giorni; chiavi
`wallet_sync_failed` e `wallet_sync_stale` di `notifications_log` portate a `sync_failed` e `sync_stale`).

Migrazioni di N3 nel repo, prima parte (movimento a mano): `0053_manual_movement` (additiva: `transactions.origin`
con il default `provider`, `transactions.idempotency_key` con la sua chiave unica per utente, indice parziale
`transactions_manual_idx` sui movimenti a mano, check `balance_entries_source_ck` allargato con `movement`, tabella
`manual_movement_accounts` con una riga per ogni conto che ha un movimento a mano, `on delete cascade`). La tabella
serve al gate G9: un saldo scritto su un conto senza movimenti a mano non fa una query in più. Non è una colonna di
`accounts`, perché la riga di un conto entra per intero nella fotografia dei numeri. Nessun dato esistente cambia. Le colonne della categoria,
`category_memory`, `category_models` e il riempimento di `category_origin` arrivano con la seconda parte. File di
recupero: [`n3-rollback.sql`](n3-rollback.sql).

Migrazioni di N3 nel repo, seconda parte (categorie automatiche): `0054_auto_categories`. Additiva. Su `transactions`:
`category_origin`, `category_confidence`, `category_model_version`, `suggested_category_id`, `category_reason`,
`category_reason_params`, `category_key` con il suo indice, e l'indice parziale `transactions_waiting_idx` sui
movimenti in attesa di una categoria (l'avviso di Expenses li conta senza una query in più, gate G9). Tabelle: `category_memory`, `category_models`. Dati:
`category_origin = 'user'` dove la categoria è stata scelta in Ledgerly, `'provider'` per le altre con una categoria;
nessuna categoria cambia. Quattro cose non erano nell'elenco del piano e servono all'interfaccia:

| Dato | Perché |
|---|---|
| `transactions.category_key` | La chiave del testo, scritta quando la cascata legge il movimento: trova i «movimenti simili» e i gruppi di «Da rivedere» senza ricalcolare ogni testo a ogni lettura |
| `category_group_marks` | La categoria che una persona ha creato da un gruppo predefinito: le tabelle statiche puntano lì (specifica §18 punto 10) |
| `category_merge_dismissals` | Le coppie «Non sono uguali»: la proposta non torna |
| `category_undos` | Lo stato di prima di un'azione su più movimenti, per «Annulla», tenuto sul server per 7 giorni |

`category_models.preparing` dice se un passaggio della cascata è in corso (specifica §18 punto 9).

**Correzione al primo tempo (15/11/2026).** La `v0.19.0` salvava i collegamenti di Wallet, Trek e investimenti con
`ON CONFLICT (user_id, provider)`: solo i collegamenti dei plugin usavano la chiave nuova. Con quell'immagine, dopo
la rimozione della chiave vecchia, il salvataggio di una credenziale sarebbe fallito. La `v0.19.1` (`df0d650`) usa la
chiave nuova in ogni salvataggio: è l'immagine precedente a N2, e con lei vale la regola 2 di §6.2. File di recupero:
[`n2-rollback.sql`](n2-rollback.sql).

Migrazioni di N6 nel repo: `0046_single_fund_model` (A1), `0047_migrate_fund_data` (A2, con la parità della copia
dentro la migrazione), `0048_fund_account_group` (A2, conto: eccezione X2). File di rollback:
[`n6-rollback.sql`](n6-rollback.sql). Il test `src/platform/db/migrations.test.ts` applica la regola 4 di §6.2 a ogni
migrazione dopo la `0045`.

**I dati dei fondi migrano in N6** (decisione H12, strada A: [`11-standardization.md`](11-standardization.md) §11.2.4).
La regola del 13/11/2026 «nessuna migrazione dei dati dei fondi, in nessun rilascio» è sostituita. La migrazione è
additiva: le tabelle vecchie restano ferme, e intatte per il rollback, fino a R5f.

Migrazioni di R5f nel repo, primo passo (R5f.1): `0076_r5f_kind_keys`. Additiva: indice unico
`payslips_active_kind_uq` (tipo di busta e numero della mensilità extra, accanto a `payslips_active_key_uq`),
`pension_competences.kind` e `extra_number` riempite dal vecchio `payslip_type`, `kind` delle buste ancora
nulle riempito dal vecchio `type`. Da qui il codice non legge più `payslips.type`, le colonne fiscali fisse
(gli importi del fondo e del registro vengono da `payslip_fields`) né `interest_rules.day_basis`. Le colonne
vecchie restano scritte fino a R5f.2. Rollback: solo le immagini `pre-r5f-1`.

Migrazione di R5f nel repo, secondo passo (R5f.2): `0077_r5f_cleanup`. Contrazione, in una transazione.
Prima un controllo dei conteggi: si ferma se una tabella ha più righe di quelle contate in produzione il
25/11/2026 (il deploy controlla prima i conteggi esatti). Poi i dati: `DELETE` delle 44 righe `quarter` di
`job_runs` (4 = A), `funds` tolto da `user_preferences.modules`, `kind` delle competenze ancora nullo dal
vecchio `payslip_type`. Poi le rimozioni: tabelle `fund_deposits`, `fund_deposit_rules`, `fund_fee_tariffs`,
`pension_rules` (intera, 5 = A), `timeoff_allowances`; colonne di `funds` (`type`, `isin`, `debit_account_id`,
`debit_day`, `ter`, `monthly_cents`, `deposit_fee_cents`, `receives_payroll`), `document_id` di
`fund_operations` e `position_snapshots`, `pension_competences.payslip_type`, `payslips.type` e le 35
colonne fiscali con `tfr_source`, `interest_rules.day_basis`, `user_preferences.patron_month/day`,
`leave_days.kind`, `trek_fraction`, `trek_kind`, `leave_types.legacy_kind`, l'indice
`payslips_active_key_uq` e i check vecchi. Check nuovi: `payslips.kind`, `pension_competences.kind` e
`leave_days.type_id` `NOT NULL`; fino a 12 mensilità extra; `documents.kind` solo `payslip`; tier dei job
senza `quarter`; movimenti dei pocket salvati solo `accrual` e `deposit`; origine dei giorni `manual` o
`external`. Non compatibile con l'immagine precedente: deploy e ritorno indietro in
[`r5f-rollback.md`](r5f-rollback.md). Fuori da R5f (3 = A): `default_range`, gruppi di conti,
`account_connections`, `sync_jobs.next_run_at` e il kind `documents`, `investment_superseded_entries`, i
check dei vocabolari aperti e `subscriptions_currency_ck`.

## 6.2 Regola di compatibilità

```mermaid
flowchart LR
  A[Rilascio N: aggiunge il nuovo, il vecchio resta e resta scritto] --> B[Rilascio N+1 o dopo: il codice usa solo il nuovo]
  B --> C[Rilascio di pulizia: toglie il vecchio, con dump e OK]
```

1. **Solo additive.** Colonne nuove nullable o con default; tabelle nuove; indici nuovi. Nessun `DROP`, nessun `ALTER TYPE`, nessun `NOT NULL` su una colonna esistente dentro un rilascio normale.
2. **Compatibilità N-1.** Lo schema del rilascio N funziona con l'immagine del rilascio N-1. Il rollback dell'immagine non richiede il ripristino del dump.
3. **Due tempi.** Un cambio che non è additivo si divide: prima si aggiunge il nuovo (e il codice scrive nei due posti), poi, in un rilascio successivo, si toglie il vecchio.
4. **Controllo nel gate.** Un test legge le migrazioni nuove del rilascio e fallisce se trova `DROP`, `RENAME`, `ALTER … TYPE`, `SET NOT NULL` o un `DELETE`/`UPDATE` senza `WHERE`, salvo un'eccezione scritta nel piano (N2 e R5f). Eccezione in più, scritta qui: **un check allargato**. Sostituire un check con uno che accetta tutti i valori di prima più valori nuovi (N6: `rule`) o con un check di formato (vocabolari aperti, regola M13) è compatibile con l'immagine precedente. Il test lo ammette solo se la migrazione crea il check nuovo nella stessa transazione.
5. **Prova di rollback.** Per ogni rilascio con migrazione: sul database di test, applica le migrazioni nuove, avvia l'immagine `pre-<id>`, esegui gli integration test di quella immagine.
6. **Modifiche ai dati**: sempre con `WHERE`, sempre in una transazione, sempre con il conteggio delle righe toccate nel commento di deploy. Dump prima.
7. **Rimozioni**: solo in N2 (una chiave unica) e in R5f. N6 e R5g non rimuovono nulla dallo schema: lasciano il vecchio fermo (N6) o ancora scritto (R5g). OK di Mattia sul SHA (`deploy-policy` "Criteria that need Mattia's OK" #1). Eccezione scritta qui: **il passo A4 di N6** cancella le righe e i file dei documenti di Cometa (decisione ST-25). Non tocca lo schema. Vuole dump, copia dei file, prova di ripristino e un OK suo sul SHA (`deploy-policy` "Criteria that need Mattia's OK" #1 e #2).

## 6.3 Dump dei rilasci

Percorso confermato da Mattia con l'OK al piano del 14/11/2026 (decisione I1).

| Punto | Proposta |
|---|---|
| Percorso | `/home/mattia/docker/projects/ledgerly-dumps/` |
| Perché lì | Sotto `projects/`, fuori dal repo Ledgerly e fuori dal repo Homelab (`projects/` è escluso). Non ha un file compose: `projects/stack.sh` la salta |
| Struttura | Una cartella per rilascio: `<id>-<sha7>/` con `ledgerly.dump` (`pg_dump -Fc`), `ledgerly.dump.sha256`, `MANIFEST.txt` (rilascio, SHA, tag precedente, data, numero dell'ultima migrazione, nomi delle immagini `pre-*`) |
| Permessi | Cartella `700`, file `600`, proprietario `1000:1000` |
| Copia dei file (N6, passo A4) | Nella cartella del rilascio: `files/` con i file dei documenti di Cometa copiati dall'archivio S3, con lo stesso percorso, e `files.sha256` con numero, dimensione e impronta di ogni file |
| Verifica | `pg_restore --list` dopo il dump. Per R5f e per il passo A4 di N6: ripristino di prova in un database temporaneo, cancellato dopo. Per il passo A4 anche: numero e impronte dei file copiati uguali a quelli dell'archivio; numero delle righe `documents` dei tipi `cometa_*` nel database ripristinato uguale alla produzione |
| Conservazione | Gli ultimi 5 rilasci con dump. Il dump del rilascio in produzione e del precedente non si cancellano mai. Il dump di R5f, e il dump con la copia dei file del passo A4 di N6, restano finché Mattia non dice di toglierli |
| Chi cancella | L'agente del filone server, alla fine di un deploy riuscito, con l'elenco di ciò che toglie nel commento di deploy |
| Immagini `pre-*` | Stessa finestra: le ultime 5. La pulizia Docker di `deploy-policy` "Docker cleanup" non le tocca finché un rollback è possibile |
| Segreti | Il dump contiene credenziali cifrate e dati personali: non esce dal server, non entra in allegati o commenti |

Il backup giornaliero dell'app (`database-backup`, su Silo `ledgerly/backups/`) resta com'è: è un'altra cosa.

## 6.4 Test «stessi numeri»

Tre livelli. Tutti nel gate G5.

**1. Parità tra superfici** (integration, sugli utenti di prova `layout` e sull'utente pesante di `npm run perf`):

```mermaid
flowchart LR
  O[Overview: patrimonio e riquadri] --- A[Somma dei conti singoli]
  A --- R[API: /summary, /accounts, /investments]
  R --- M[MCP: get_summary, list_accounts, list_investments]
  M --- E[Export]
  O --- I[Investments: totale = riquadro Investments]
```

| Uguaglianza | Da quando |
|---|---|
| Totale di Overview = somma delle righe visibili dei conti = `netWorth` di `GET /summary` = `get_summary` | N0 (esiste in parte: `src/modules/accounts/currency.itest.ts:114-119`, `src/platform/mcp/mcp.itest.ts`) |
| Riquadro di Overview = subtotale del gruppo nella lista | R5b |
| Saldo di un conto: pagina del conto = riga di Overview = `GET /accounts` = `list_accounts` | N0 |
| Valore di un servizio: Investments = saldo `portfolio` del conto = Overview = `GET /investments` | R2 (investments), chiude INV-3 |
| Valore e guadagno di un fondo: pagina del fondo = riga nella home Investments = export | N6 (un solo motore), R2 (funds); chiude FND-1, FND-3 |
| Fondo migrato: `fundFlows` = flussi del motore vecchio, campo per campo; fotografia di Cometa uguale byte per byte | N6 |
| Subtotale di ogni gruppo di Investments = riquadro di Overview; nessuna riga con `kind` diverso da `service`, `manual_portfolio`, `pension_fund` | R5b |
| Le 14 buste paga applicate, rilette con il profilo: stessi valori. Residui di ferie e ROL uguali per anno | R5g |
| Spesa del periodo: testata di Expenses = somma del breakdown = budget = `GET /transactions` | R2 (transactions), chiude TRX-4 |
| Per ogni modulo: valore dell'azione = valore della rotta = valore dello strumento MCP | R2, passo del modulo |
| Per ogni modulo: valore della pagina vecchia = valore della pagina nuova | R3, passo del modulo |
| 10 numeri chiave: valore mostrato da ogni client = valore dell'API | C1 |

**2. Fotografia dei numeri** (script `numbers-snapshot`, nasce in N0):

- Legge, per un utente, un elenco fisso di numeri attraverso i servizi di lettura: patrimonio e riquadri per 24 mesi, saldo di ogni conto a fine mese, entrate, uscite e `net` per mese, spesa per categoria, budget, abbonamenti, pocket, interessi maturati, valore, versato, guadagno e rendimento di ogni servizio e di ogni fondo per anno, residui di ferie, netto delle buste paga.
- Scrive un file JSON ordinato e il suo `sha256`.
- Uso: prima e dopo ogni passo di refactor e ogni deploy. Un numero diverso ferma il rilascio.
- Eccezione dichiarata: dopo «Applica» di un passaggio reale di N4 la fotografia è diversa da prima, per le sole coppie di giroconti elencate nel rapporto (decisione H40; [`03-releases.md`](03-releases.md) «N4», X1). Dopo «Annulla passaggio» torna uguale.
- Sugli utenti di prova il file sta nel repo come riferimento dei test.
- In produzione gira in una transazione di sola lettura. Il file resta nella cartella del rilascio in `ledgerly-dumps/` con permessi `600`. Nei commenti va solo l'esito: «uguale» oppure il numero di differenze e i loro nomi, mai i valori.

**3. Calcoli approvati** (unit):

- I test esistenti di `pnl.ts`, `xirr.ts`, `period.ts`, interessi e Cometa si spostano con il codice, senza cambiare le asserzioni.
- N6: gli ingressi e le uscite dei due fondi di prova (uno con sorgente `bank_debit`, uno con sorgente `payroll`) entrano nel file di riferimento. Prove SN1-SN6 di [`11-standardization.md`](11-standardization.md) §11.2.4.
- Prima di R2 (funds e investments): un file di riferimento con ingressi e uscite reali, resi anonimi, per Modified Dietz, XIRR, costo medio, taglio a 12 mesi, tre stadi del denaro dei fondi. Il codice nuovo deve dare le stesse uscite.

## 6.5 Client: cache e idempotenza

| Regola | Dettaglio |
|---|---|
| Cache | Solo lettura. Le risposte dell'API già lette, con la data della risposta. Nessun database locale, nessun totale calcolato sul client |
| Scritture | Ogni scrittura dell'API porta una chiave di idempotenza. Il server tiene la chiave e la risposta per 24 ore: un secondo invio restituisce la stessa risposta |
| Senza rete | Nessuna scrittura. Unica eccezione: un file condiviso verso l'app Android resta in coda e parte al ritorno della rete |
| Liste | ETag o `updatedAt`; liste con cursore |
| Importi | Sul filo: stringa decimale, valuta e data come campi separati (`src/platform/api/json.ts:9`) |
