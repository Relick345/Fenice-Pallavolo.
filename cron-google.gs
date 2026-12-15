/* Battito affidabile per le notifiche di Fenice · Google Apps Script
 *
 * Perche': gli "schedule" di GitHub Actions non sono garantiti (dal 14/12 22:43 al 15/12 22:00:
 * 1 sola esecuzione schedulata su ~570 attese). I trigger a tempo di Apps Script invece girano.
 * Questo script NON manda notifiche: ogni 5 minuti chiede a GitHub di avviare notifiche.yml
 * (workflow_dispatch). Tutta la logica resta in notifiche.mjs.
 *
 * Costi e limiti reali (account Google personale gia' esistente, nessun account nuovo):
 *   - 288 chiamate al giorno; quota UrlFetch 20.000/giorno; durata trigger ~1 s su 90 min/giorno.
 *   - GitHub Actions su repo pubblico: minuti gratuiti senza limite.
 *
 * Installazione (una volta, solo il proprietario, ~5 minuti):
 *   1. GitHub -> Settings -> Developer settings -> Personal access tokens -> Fine-grained tokens ->
 *      Generate new token. Repository access: "Only select repositories" -> Fenice-Pallavolo.
 *      Permissions -> Repository -> Actions: "Read and write". Nient'altro. Scadenza: la piu' lunga
 *      proposta (segnarsela: alla scadenza il battito si ferma e il registro di Apps Script lo dice).
 *   2. script.google.com -> Nuovo progetto -> incolla questo file.
 *   3. Impostazioni progetto (ingranaggio) -> Proprieta' script -> aggiungi GITHUB_TOKEN = <token>.
 *      Il token NON va mai scritto qui dentro: questo file sta su un repo pubblico.
 *   4. Esegui la funzione "installa" una volta e accetta le autorizzazioni.
 *   5. Esegui "giro" una volta: deve scrivere "OK 204". Da li' parte da solo ogni 5 minuti.
 */

// Id numerico del repo Relick345/Fenice-Pallavolo. : evita problemi col punto finale del nome
const REPO_ID = 1422694411;
const WORKFLOW = 'notifiche.yml';
const RAMO = 'main';

function giro() {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('Manca GITHUB_TOKEN in Impostazioni progetto -> Proprieta script');
  const r = UrlFetchApp.fetch(
    'https://api.github.com/repositories/' + REPO_ID + '/actions/workflows/' + WORKFLOW + '/dispatches',
    {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      payload: JSON.stringify({ ref: RAMO }),
      muteHttpExceptions: true
    }
  );
  const codice = r.getResponseCode();
  if (codice !== 204) {
    // 401 = token scaduto o sbagliato · 403 = token senza permesso Actions · 404 = repo/workflow/ramo errati
    throw new Error('GitHub ha risposto ' + codice + ': ' + r.getContentText().slice(0, 300));
  }
  console.log('OK ' + codice);
}

function installa() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('giro').timeBased().everyMinutes(5).create();
  console.log('Trigger creato: giro() ogni 5 minuti');
}

function ferma() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  console.log('Battito fermato');
}
