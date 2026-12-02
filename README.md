# Portfolio — Maria Giovanna Di Bitonto

Versione sfogliabile pronta per GitHub Pages. Il portfolio originale è già incluso: 26 pagine in formato orizzontale, senza modifiche al PDF.

## Pubblicazione: 5 passaggi

1. Estrai questo ZIP sul computer. Apri la cartella estratta.
2. Il file **portfolio.pdf** è già incluso. Non devi sostituire nulla.
3. Su GitHub crea un repository pubblico, per esempio **sfogliabile**. Carica **il contenuto** della cartella estratta nella radice del repository, comprese le cartelle **assets** e **vendor**. Non caricare lo ZIP e non mettere tutto dentro un'ulteriore sottocartella. Puoi trascinare file e cartelle nella schermata **Add file → Upload files**. Conferma con **Commit changes**.
4. Vai in **Settings → Pages**. In **Source** scegli **Deploy from a branch**, poi **main** e **/(root)**. Premi **Save**.
5. Attendi il completamento della pubblicazione. Il collegamento sarà `https://TUO-USERNAME.github.io/sfogliabile/`. GitHub mostra l'indirizzo effettivo nella stessa pagina delle impostazioni.

Se usi l'account `alessandromandelli` e chiami il repository `sfogliabile`, l'indirizzo sarà `https://alessandromandelli.github.io/sfogliabile/`.

Non occorrono un dominio a pagamento, API, servizi esterni, Node.js o una compilazione. Il codice funziona anche se il repository ha un altro nome. GitHub Pages pubblica il contenuto: usa documenti destinati alla condivisione pubblica.

## Come cambiare il documento

Sostituisci il file `portfolio.pdf` nel repository e conferma la modifica. Dopo la nuova pubblicazione il link rimane lo stesso. Se il browser mostra ancora il documento precedente, ricarica la pagina.

Il lettore mostra il PDF incluso nel sito. Per cambiare il documento online sostituisci `portfolio.pdf` nel repository; il caricamento di altri PDF dall’interfaccia è stato rimosso.

## Personalizzazione facoltativa

Modifica `config.js`:

```js
window.FLIPBOOK_CONFIG = {
  brand: "PORTFOLIO",
  title: "Maria Giovanna Di Bitonto",
  pdf: "./portfolio.pdf",
  downloadName: "portfolio.pdf"
};
```

Lascia `title` vuoto per usare il titolo nei metadati del PDF; per un file aperto localmente, in mancanza di titolo viene usato il nome del file. Il PDF predefinito deve trovarsi nello stesso sito per evitare restrizioni tra siti diversi. I colori sono all'inizio di `assets/style.css`.

## Comandi

L'interfaccia contiene il portfolio e due righe di controlli nella parte bassa:

- Riga superiore: lente con +, lente con −, schermo intero e download, tutti con la sola icona.
- Riga inferiore: freccia precedente, numero della pagina e totale, freccia successiva.

Il numero di pagina è modificabile: inserisci la pagina desiderata e premi Invio. Si può anche sfogliare con il mouse o con un gesto orizzontale sul telefono. I tasti freccia, Home e Fine/End permettono di spostarsi da tastiera.

Lo zoom agisce direttamente sul libro, senza aprire un'altra finestra. Si va dal 50% al 300%; quando il libro supera lo spazio disponibile puoi scorrere in orizzontale e verticale per leggere i dettagli. Su telefono, quando sei in ingrandimento, scorri per esplorare la pagina e usa le frecce in basso per cambiare pagina. I controlli rimangono disponibili sotto il documento.

Il download restituisce il PDF originale. Lo schermo intero funziona nei browser che lo supportano; su alcuni iPhone è disponibile soltanto la normale vista del browser.

Su schermi ampi si vedono due pagine; sugli schermi stretti una. La prima pagina è la copertina. Le proporzioni del documento sono mantenute.

## Aggiornamento dell'interfaccia

La versione aggiornata rimuove intestazione, caricamento di altri PDF, etichette del tipo di vista, istruzioni, motto e versione visibile. Corregge il posizionamento delle pagine durante l'animazione per impedire che si accodino sotto il libro. Le immagini delle pagine vengono preparate prima dello sfoglio con i pulsanti.

Per aggiornare un sito già pubblicato sostituisci i file e le cartelle con quelli di questo pacchetto. Il PDF è già incluso. Non occorre cambiare il collegamento al sito. Se compare ancora l'interfaccia precedente, ricarica la pagina.

## Anteprima sul computer

Il doppio clic su `index.html` non basta: il lettore usa moduli JavaScript e un worker che richiedono un server HTTP. Il modo più semplice per provarlo è pubblicarlo su GitHub Pages.

Se Python è già installato, apri un terminale nella cartella estratta ed esegui:

```sh
python -m http.server 8000
```

Poi apri `http://localhost:8000`. Su macOS/Linux il comando potrebbe essere `python3`.

## Contenuto del pacchetto

| File o cartella | Funzione |
| --- | --- |
| `index.html` | Pagina iniziale |
| `config.js` | Titolo, marchio e percorso del PDF |
| `portfolio.pdf` | Portfolio originale già incluso |
| `assets/` | Interfaccia, stili e icona |
| `vendor/` | Librerie incluse e rispettive licenze |
| `.nojekyll` | Disattiva l'elaborazione Jekyll su GitHub Pages |

Tieni tutte le cartelle incluse: contengono anche font e decodificatori usati da alcuni PDF. Il pacchetto include le dipendenze in locale: non dipende da CDN e non richiede chiavi o abbonamenti. La lettura non attiva servizi di analisi o invii di file.

## Limiti pratici

Le pagine sono disegnate dal PDF e mostrate come immagini. L'aspetto viene mantenuto; testo selezionabile, collegamenti cliccabili, moduli, video e ricerca nel testo non sono implementati nel visualizzatore. Il PDF originale resta disponibile per scaricarlo e usare queste funzioni in un lettore PDF. I controlli dell'interfaccia sono etichettati e utilizzabili da tastiera.

Il lettore prepara le pagine vicine a quelle aperte e limita la cache per contenere la memoria. Un documento molto pesante richiede comunque tempo per essere scaricato e visualizzato, soprattutto sui telefoni. Usa immagini ottimizzate e browser aggiornati.

Per il caricamento web su GitHub ogni file deve rispettare il limite del servizio (attualmente 25 MiB); per file più grandi occorre usare Git/GitHub Desktop e rispettare gli ulteriori limiti di GitHub Pages. Non è implementata una protezione degli accessi.

## Componenti e licenze

- [PDF.js](https://github.com/mozilla/pdf.js), `pdfjs-dist` **6.5.438**, Mozilla e collaboratori: licenza Apache 2.0. È inclusa la build legacy per una maggiore compatibilità, con CMap, font, profili colore e decodificatori. Le 168 CMap originali sono raccolte in `vendor/pdfjs/cmaps.bin`, letto da `assets/binary-data.js`, per ridurre il numero di file da caricare. Vedi `vendor/pdfjs/LICENSE`, `vendor/pdfjs/CMAPS-LICENSE` e le licenze nelle sottocartelle.
- [StPageFlip](https://github.com/Nodlik/StPageFlip), `page-flip` **2.0.7**, Nodlik: licenza MIT. Vedi `vendor/PAGE-FLIP-LICENSE.txt`.
- Interfaccia del visualizzatore: licenza MIT, vedi `LICENSE`. Il PDF del portfolio conserva i diritti della propria autrice e non rientra nella licenza del codice.

Guida ufficiale GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
