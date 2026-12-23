# Habix Shortcuts 0.1.2

Conferma identità da widget/servizio con impronta oppure PIN del
telefono, secondo il metodo registrato in Habix Confirm.

- Testi e badge aggiornati: «Conferma identità da widget» invece di
  «Impronta da widget»; dal pannello Home Assistant autenticato la
  conferma continua a non essere mai chiesta.
- Audit: ogni esecuzione confermata registra `auth_method`
  (`biometric` o `device_credential`), il metodo verificato da
  Habix Confirm tramite la chiave che ha firmato; visibile anche
  nelle ultime esecuzioni del pannello.
- API telefono: aggiunti `requires_identity` accanto ai campi
  storici `requires_fingerprint` (compatibilità app/widget), e
  `auth_method` nello stato esecuzione.
- Nessun cambio a permessi, origine lato server, stop al primo
  fallimento o annullamento: senza conferma non parte nessun passo.
