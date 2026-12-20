/* Email degli avvisi di Fenice · Google Apps Script
 *
 * Perche': su alcuni telefoni Android il banner delle notifiche di un sito lo nasconde il sistema, e dal
 * web non si puo' ne' vedere ne' cambiare. L'email invece arriva nell'app Gmail, gia' presente su ogni
 * Android, senza scaricare niente. Questo script NON decide cosa mandare: riceve da notifiche.mjs
 * (GitHub Actions) destinatario, oggetto e testo, e li spedisce dal tuo Gmail. Gratis, nessun account nuovo.
 *
 * Limiti reali: account Gmail personale = 100 destinatari al giorno (MailApp). Lo script ne usa al massimo 80
 * e poi risponde "quota" senza spedire; l'indomani riparte. Sono pochi avvisi al giorno, solo a chi ha acceso
 * "Ricevi anche l'email" nell'app.
 *
 * Installazione (una volta, solo il proprietario, ~5 minuti):
 *   1. script.google.com -> Nuovo progetto -> incolla questo file (puoi usare lo stesso progetto di cron-google.gs).
 *   2. Impostazioni progetto (ingranaggio) -> Proprieta' script -> aggiungi MAIL_TOKEN = una stringa lunga e
 *      casuale (es. da terminale: openssl rand -hex 24). Il token NON va scritto qui: il repo e' pubblico.
 *   3. Esegui una volta la funzione "prova" e accetta le autorizzazioni (ti arriva un'email di prova).
 *   4. Distribuisci -> Nuova distribuzione -> tipo "App web" -> Esegui come: Me -> Chi ha accesso: Chiunque
 *      -> Distribuisci. Copia l'URL che finisce in /exec.
 *   5. GitHub -> repo -> Settings -> Secrets and variables -> Actions -> New repository secret, due volte:
 *        MAIL_URL   = l'URL /exec del punto 4
 *        MAIL_TOKEN = la stessa stringa del punto 2
 *   Fatto: il controllo successivo usa l'email da solo. Se cambi il codice qui, serve una nuova distribuzione.
 */

const LIMITE_GIORNALIERO = 80;

function esito(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return esito({ ok: true, servizio: 'Fenice email', restanti: MailApp.getRemainingDailyQuota() });
}

function doPost(e) {
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const props = PropertiesService.getScriptProperties();
    const token = props.getProperty('MAIL_TOKEN');
    if (!token || d.token !== token) return esito({ ok: false, errore: 'token' });
    const a = String(d.a || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)) return esito({ ok: false, errore: 'indirizzo' });

    const oggi = Utilities.formatDate(new Date(), 'Europe/Rome', 'yyyyMMdd');
    const usate = props.getProperty('GIORNO') === oggi ? Number(props.getProperty('USATE') || 0) : 0;
    if (usate >= LIMITE_GIORNALIERO || MailApp.getRemainingDailyQuota() < 2) return esito({ ok: false, errore: 'quota' });

    MailApp.sendEmail({
      to: a,
      subject: String(d.oggetto || 'Fenice').slice(0, 120),
      body: String(d.corpo || '').slice(0, 2000),
      name: 'Fenice Roma Pallavolo'
    });
    props.setProperties({ GIORNO: oggi, USATE: String(usate + 1) });
    return esito({ ok: true });
  } catch (err) {
    return esito({ ok: false, errore: String(err && err.message || err).slice(0, 150) });
  }
}

// Esegui questa a mano una volta: serve ad autorizzare l'invio e ti manda un'email di prova.
function prova() {
  MailApp.sendEmail(Session.getActiveUser().getEmail(), 'Fenice · prova email', 'Se leggi questo, lo script email di Fenice e\' autorizzato.');
  console.log('Email di prova inviata a ' + Session.getActiveUser().getEmail());
}
