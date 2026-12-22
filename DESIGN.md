# DESIGN.md — Fenice Roma Pallavolo

Direzione: **"Palazzetto di sera"**. Un'app da telefono per famiglie e atleti
che controllano orari, risultati e classifiche in pochi secondi, spesso in
palestra. Le superfici di marca sono color notte (testata, barra in basso,
segnapunti): il logo a fiamma risalta su quel blu-nero come le luci di un
palazzetto. L'arancio fiamma resta per le azioni e per "noi", l'oro solo per
quello che succede adesso.

Pensata **per il telefono** (sotto i 700 px). Il computer eredita solo i
colori; i componenti ridisegnati valgono sotto i 700 px.

I valori stanno in `index.html`, nell'ultimo blocco di stile
(`REBRAND "PALAZZETTO DI SERA"`). Le pagine usano i nomi, mai i valori.

## Colore

| Token | Chiaro | Scuro | Ruolo |
|---|---|---|---|
| `--notte-950` | `#0B1020` | `#0B1020` | testata, barra in basso, segnapunti; testo principale su chiaro |
| `--notte-900` | `#131A2E` | — | schede nel tema scuro |
| `--notte-800` | `#1E2740` | — | superfici secondarie scure, pulsanti del segnapunti |
| `--notte-700` | `#2C3652` | — | bordi nel tema scuro |
| `--grigio-500` | `#545E72` | — | testo secondario su chiaro (6.5:1 sul bianco) |
| `--grigio-300` | `#A7B0C2` | — | testo secondario su scuro (7.8:1) |
| `--grigio-200` | `#DCE0E8` | — | bordi su chiaro |
| `--grigio-100` | `#EBEDF2` | — | superfici secondarie, etichette |
| `--grigio-50` | `#F3F4F7` | — | sfondo della pagina |
| `--fiamma` | `#FF5A1F` | `#FF7A45` | **primario**: pulsanti, scheda attiva nella barra, segno di "noi" |
| `--fiamma-ink` | `#C2400F` | `#FF8C5A` | fiamma usata come testo (nome Fenice, link) — 5.2:1 sul bianco |
| `--oro` | `#FFC233` | `#FFC233` | **unico accento**: prossima partita, "oggi", servizio, focus |
| `--su-fiamma` | `#0B1020` | — | testo sopra fiamma (6.1:1) e oro (11.7:1) |
| `--ok` | `#17784C` | `#4ADE9A` | vittoria |
| `--ko` | `#C8372D` | `#FF8A80` | sconfitta, errori |
| `--attenzione` | `#9A5B00` | `#FFC233` | "da segnare", avvisi |

Regole:
- La fiamma non è un colore di sfondo per i filtri: un filtro scelto è
  **notte** (chiaro) o **bianco** (scuro). Fiamma = qualcosa che si preme o "noi".
- Niente sfumature sul testo; la sfumatura giallo-rosso vive solo nel logo.
- I colori delle squadre nel segnapunti li sceglie l'utente e restano suoi.

## Caratteri

- **Barlow Condensed** 700/800, maiuscolo: titoli, nomi squadra, orari,
  punteggi, numeri. È il carattere da tabellone.
- **Manrope** 500/600/700/800: tutto il resto.

| Uso | Dimensione / interlinea | Peso |
|---|---|---|
| Punteggio segnapunti | fino a 76 px+ / 1 | Barlow 800 |
| Risultato in scheda | 34 / 1 | Barlow 800 |
| Titolo foglio | 28 / 1 | Barlow 800 |
| Numeri riepilogo, punti classifica | 28 / 20 | Barlow 800 |
| Orario partita | 24 / 1 | Barlow 800 |
| Nome squadra | 21 / 1.05 | Barlow 700 |
| Testo, menu, ricerca | 16 / 1.5 | Manrope 600 |
| Data del giorno | 15 / 1.2, spaziatura .07em | Barlow 800 |
| Filtri, palestra, azioni | 13 / 1.3 | Manrope 700 |
| Etichette (categoria, in casa, andata) | 11 / 1, maiuscolo, .05em | Manrope 800 |

Nessun testo sotto gli 11 px. Tutte le misure moltiplicano `--scala`
(la "Grandezza scritte" del menu).

## Spazi

Base 4: `--s-1` 4 · `--s-2` 8 · `--s-3` 12 · `--s-4` 16 · `--s-5` 20 ·
`--s-6` 24 · `--s-8` 32. Margine laterale del telefono 16 px, spazio tra le
schede 12 px, interno scheda 16 px. Ogni cosa da toccare è alta almeno 40 px,
i pulsanti principali 48 px o più.

## Forma e profondità

Raggi: `--r-xs` 6 (etichette) · `--r-sm` 10 (pulsanti piccoli) · `--r-md` 14
(pulsanti, campi) · `--r-lg` 18 (schede) · `--r-xl` 24 (testata, fogli) ·
`--r-pill` (filtri, stato).

Ombre: le schede **non** hanno ombra, solo un bordo da 1 px. Ombra solo per
ciò che galleggia: barra in basso e menu a comparsa (`--shadow-md`).

## Componenti

- **Testata e barra in basso seguono il tema**: in chiaro sono bianche (bordo
  sottile, ombra leggera, icone grigie); in scuro sono notte. La testata ha la
  trama a rete appena visibile, angoli bassi arrotondati, logo a sinistra e
  "Accedi" a pillola fiamma a destra. Nella barra la scheda attiva ha l'icona
  dentro una pillola fiamma. Durante una partita nel segnapunti la barra è
  sempre notte, come il tabellone.
- **Filtri**: pillole da 40 px, scelto = notte pieno.
- **Data del giorno**: resta in cima mentre si scorre, con trattino fiamma.
- **Scheda partita**: in alto resta il disegno di prima (categoria a pillola,
  orario con orologio, squadre affiancate con "VS" o risultato al centro).
  La parte centrale è compatta: un filo, poi su una riga sola le etichette a
  sinistra e le azioni a destra (FIPAV come parola, calendario e condividi come
  icone da 36 px su fondo grigio chiaro); sotto, dopo un filo tratteggiato, la
  palestra. Niente riquadro grigio. La prossima partita ha un bordo oro.
- **Pulsanti**: primario fiamma con testo notte; secondario bianco con bordo;
  sul notte, secondario trasparente con bordo chiaro. Premuto: scala .97.
  Focus: anello oro 3 px. Disattivato: opacità 45%.
- **Classifica**: tabella in scheda bianca, punti in Barlow; riga Fenice con
  barra fiamma a sinistra e fondo fiamma al 9%.
- **Segnapunti**: setup su schede bianche col bordo sinistro del colore
  squadra; in partita tutto ciò che non è una squadra è notte.
  - Ogni punto viene salvato in ordine: chi l'ha fatto e chi batteva.
  - In partita, sotto la riga in alto, c'è la **scia delle serie**: un
    quadratino per serie col colore della squadra e quanti punti di fila
    (es. 1 · 3 · 3); l'ultima a destra, cerchiata.
  - Sotto il conto dei set, i parziali già giocati. Nel 5° set sul 2–2 di una
    partita a 25 si va a 15 ("TIE-BREAK") e a 8 punti avvisa del cambio campo.
  - Il time-out apre un cerchio di 30″ col colore della squadra.
  - A fine partita e nella lista delle partite: **Punto per punto**, con
    tabella (punti, punti col proprio servizio, cambi palla, serie più lunga,
    massimo vantaggio, sorpassi) e, per ogni set, il grafico dell'andamento
    (linea del vantaggio, sopra lo zero avanti la prima squadra, sotto la
    seconda, nomi scritti accanto; toccando si legge il punteggio a quel punto)
    e la sequenza del set in due viste, scelte con un bottoncino a due voci
    (Punti / Serie) che il telefono ricorda:
    - **Punti** (predefinita): un pallino per punto, da sinistra a destra, nella
      riga in alto se l'ha fatto la prima squadra, in basso la seconda; un
      piccolo spazio ogni 5 punti per contarli a colpo d'occhio;
    - **Serie**: un quadratino per serie con quanti punti di fila.
    Pulsante "Condividi il risultato".
- **Fogli**: titolo in Barlow con un rombo fiamma davanti.

## Icone e immagini

Icone a tratto (stile Feather/Lucide), 2 px, 16–20 px, sempre col colore del
testo vicino; mai emoji come icone dell'interfaccia (le emoji restano solo
come scelta dell'utente nel segnapunti). Nessuna foto: l'unica immagine è il
logo.
