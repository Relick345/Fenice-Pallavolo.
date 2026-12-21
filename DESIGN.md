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

- **Testata**: fascia notte a tutta larghezza con trama a rete da
  pallavolo appena visibile, angoli bassi arrotondati, logo a sinistra,
  "Accedi" a pillola fiamma a destra.
- **Barra in basso (dock)**: blocco notte sospeso a 8 px dal bordo, raggio 22.
  La scheda attiva ha l'icona dentro una pillola fiamma e l'etichetta bianca.
- **Filtri**: pillole da 40 px, scelto = notte pieno.
- **Data del giorno**: resta in cima mentre si scorre, con trattino fiamma.
- **Scheda partita**: categoria e orario grande in alto; squadre **una sopra
  l'altra** (casa sopra) con un puntino, "noi" in fiamma; risultato o "VS" a
  destra; sotto un filo, etichette, tre azioni larghe uguali (FIPAV,
  Calendario, Condividi) e la palestra. La prossima partita ha bordo oro.
- **Pulsanti**: primario fiamma con testo notte; secondario bianco con bordo;
  sul notte, secondario trasparente con bordo chiaro. Premuto: scala .97.
  Focus: anello oro 3 px. Disattivato: opacità 45%.
- **Classifica**: tabella in scheda bianca, punti in Barlow; riga Fenice con
  barra fiamma a sinistra e fondo fiamma al 9%.
- **Segnapunti**: setup su schede bianche col bordo sinistro del colore
  squadra; in partita tutto ciò che non è una squadra è notte.
- **Fogli**: titolo in Barlow con un rombo fiamma davanti.

## Icone e immagini

Icone a tratto (stile Feather/Lucide), 2 px, 16–20 px, sempre col colore del
testo vicino; mai emoji come icone dell'interfaccia (le emoji restano solo
come scelta dell'utente nel segnapunti). Nessuna foto: l'unica immagine è il
logo.
