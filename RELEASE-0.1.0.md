# Habix Shortcuts 0.1.0

Prima versione.

- Pannello «Habix Shortcuts» in barra laterale per tutti gli utenti:
  crea, modifica, elimina e condividi i tuoi shortcut; l'admin vede
  tutto. Permessi applicati lato server.
- Passi in ordine: azioni curate (luci, interruttori, ventilatori,
  basculanti/tapparelle, serrature, allarme, script, scene),
  condizioni che saltano solo la prossima azione, attese a tempo e di
  stato.
- Impronta obbligatoria e non disattivabile per disarmo, apertura
  basculante, serratura e script, via Habix Confirm; annullamento =
  nessun passo, modifica dopo la richiesta = esecuzione fermata,
  scadenza 90 secondi.
- Esito verificato sullo stato reale dopo ogni azione; stop al primo
  fallimento (default) con motivo per passo; storico ultime 100
  esecuzioni; notifica opzionale a fine esecuzione.
- Allarme Fracarro Defender comandato dal suo coordinator confermato:
  il codice non passa da Shortcuts né dal telefono.
- API telefono per i widget dell'app Habix (device token Habix
  Confirm): shortcut, esecuzione, stato, e lista spesa delegata a
  Smart Basket se presente.
- Servizio `habix_shortcuts.run` per le automazioni, con utente di
  contesto obbligatorio e impronta se sensibile.
