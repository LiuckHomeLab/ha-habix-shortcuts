# Habix Shortcuts

Shortcut configurabili da interfaccia per Home Assistant: azioni,
condizioni e attese in ordine («disarma l'allarme e apri la
basculante», «buonanotte», «film»), eseguite in Home Assistant con un
tocco dal pannello o dai widget dell'app Habix. Niente YAML.

![Icona Habix Shortcuts](custom_components/habix_shortcuts/brand/icon.png)

![Pannello Habix Shortcuts](docs/pannello.png)

![Editor di uno shortcut](docs/editor.png)

*Screenshot dal pannello vero, dati di esempio.*

## Come funziona

- **Pannello «Habix Shortcuts»** in barra laterale, per tutti gli
  utenti: ognuno crea, modifica ed elimina i propri shortcut e li
  condivide con chi vuole. Un amministratore vede e modifica tutto.
- **Passi in ordine**: azione, condizione (se non è vera salta solo la
  prossima azione), attesa a tempo, attesa di uno stato.
- **Azioni curate**, non servizi arbitrari: luci, interruttori,
  ventilatori, basculanti/tapparelle, serrature, allarme, script e
  scene, solo con le azioni sensate per ciascun dominio.
- **Impronta obbligatoria e non disattivabile** per le azioni
  sensibili — disarmo allarme, apertura basculante, apertura
  serratura, script — tramite [Habix Confirm](https://github.com/LiuckHomeLab/ha-habix-confirm).
  La regola è applicata dal server: anche un client modificato non la
  aggira. Annullando l'impronta non parte nessun passo; se lo shortcut
  viene modificato dopo la richiesta, l'esecuzione si ferma.
- **Esito verificato passo per passo**: dopo ogni azione lo stato
  reale dell'entità viene controllato (basculante aperta, allarme
  disarmato, luce accesa…). Se un passo fallisce, gli altri non
  partono (disattivabile per shortcut) e l'esito dice perché.
- **Allarme Fracarro Defender**: il comando passa dal suo coordinator
  confermato con l'impronta; il codice allarme non lascia mai Home
  Assistant e non arriva al telefono. Un allarme generico che richiede
  un codice viene segnalato onestamente come non comandabile.
- **Telefono**: API per i widget dell'app Habix già abbinata con
  Habix Confirm (stesso dispositivo, nessun token Home Assistant sul
  telefono): elenco shortcut, esecuzione, stato passo per passo e —
  se [Smart Basket](https://github.com/LiuckHomeLab/ha-smart-basket)
  è installata — conteggio, suggerimenti e inserimento nella lista
  spesa.
- **Automazioni**: servizio `habix_shortcuts.run` con `shortcut_id`;
  richiede un utente nel contesto e, se lo shortcut è sensibile, la
  conferma con impronta sul telefono di quell'utente.
- **Storico**: ultime 100 esecuzioni (chi, quando, esito per passo),
  nessun segreto registrato. Notifica opzionale a fine esecuzione.

## Installazione

1. Installa l'integrazione (HACS/Marketplace o copia manuale di
   `custom_components/habix_shortcuts/`) e aggiungila in
   **Impostazioni → Dispositivi e servizi** (una volta sola, da
   amministratore).
2. Per l'impronta serve **Habix Confirm** con il telefono abbinato;
   senza, gli shortcut sensibili non partono e lo dicono.
3. Per il widget lista spesa serve **Smart Basket**; senza, il widget
   mostra solo gli shortcut.

## Limiti dichiarati

- Le condizioni nel pannello si scelgono tra le entità dei domini
  curati; il server accetta qualsiasi entità esistente.
- Toggle, script, scene e «ferma basculante» non hanno uno stato
  atteso univoco: vale l'esito del servizio, senza verifica di stato.
- Un'esecuzione in attesa di impronta scade dopo 90 secondi; una
  interrotta da un riavvio di Home Assistant viene segnata come tale,
  mai ripresa in silenzio.

## Test

`python3 -m unittest discover -s tests` — logica pura (validazione,
sensibilità, permessi) e motore di esecuzione con Home Assistant
simulato, fuori da HA.
