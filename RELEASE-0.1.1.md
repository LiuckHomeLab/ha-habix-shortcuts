# Habix Shortcuts 0.1.1

- **Impronta solo da widget/app Habix**: dal widget resta obbligatoria
  e non disattivabile per le azioni sensibili (disarmo, apertura
  basculante, serratura, script) e per gli shortcut in cui l'utente
  l'ha attivata; annullandola non parte nessun passo.
- **Dal pannello Habix Shortcuts in Home Assistant, con utente già
  autenticato, l'impronta non viene più chiesta**, nemmeno per le
  azioni sensibili: restano i permessi per utente applicati lato
  server (proprietario, assegnati, admin).
- L'origine dell'esecuzione (pannello, telefono o servizio) è
  determinata dal server dal canale d'ingresso, mai da un flag
  dichiarato dal client.
- **Servizio `habix_shortcuts.run`/automazioni**: l'impronta resta
  obbligatoria se lo shortcut è sensibile o la richiede, con utente
  di contesto obbligatorio e conferma sul suo telefono: un'automazione
  non è una sessione interattiva autenticata, niente bypass.
- Testi del pannello aggiornati («Impronta da widget»), audit con
  origine dell'esecuzione, stop al primo fallimento invariato.
