# Sfogliabile — PDF come un libro su GitHub Pages

Un visualizzatore statico con effetto di sfoglio. Include un PDF dimostrativo di 6 pagine, da sostituire con il tuo documento.

## Pubblicazione: 5 passaggi

1. Estrai questo ZIP sul computer. Apri la cartella estratta.
2. Sostituisci **documento.pdf** con il tuo PDF, rinominandolo esattamente **documento.pdf** (minuscolo). Il PDF deve avere le pagine nell'ordine di lettura, non imposte per la stampa: una pagina del PDF corrisponde a una pagina del libro.
3. Su GitHub crea un repository pubblico, per esempio **sfogliabile**. Carica **il contenuto** della cartella estratta nella radice del repository, comprese le cartelle **assets** e **vendor**. Non caricare lo ZIP e non mettere tutto dentro un'ulteriore sottocartella. Puoi trascinare file e cartelle nella schermata **Add file → Upload files**. Conferma con **Commit changes**.
4. Vai in **Settings → Pages**. In **Source** scegli **Deploy from a branch**, poi **main** e **/(root)**. Premi **Save**.
5. Attendi il completamento della pubblicazione. Il collegamento sarà `https://TUO-USERNAME.github.io/sfogliabile/`. GitHub mostra l'indirizzo effettivo nella stessa pagina delle impostazioni.

Se usi l'account `alessandromandelli` e chiami il repository `sfogliabile`, l'indirizzo sarà `https://alessandromandelli.github.io/sfogliabile/`.

Non occorrono un dominio a pagamento, API, servizi esterni, Node.js o una compilazione. Il codice funziona anche se il repository ha un altro nome. GitHub Pages pubblica il contenuto: usa documenti destinati alla condivisione pubblica.

## Come cambiare il documento

Sostituisci il file `documento.pdf` nel repository e conferma la modifica. Dopo la nuova pubblicazione il link rimane lo stesso. Se il browser mostra ancora il documento precedente, ricarica la pagina.

Il pulsante **Apri PDF** permette di provare un PDF dal computer o telefono. Lo legge localmente, non lo carica sul sito e non lo rende disponibile agli altri visitatori. Per cambiare il documento online devi sostituire il PDF nel repository.

## Personalizzazione facoltativa

Modifica `config.js`:

```js
window.FLIPBOOK_CONFIG = {
  brand: "SFOGLIABILE",
  title: "Titolo della pubblicazione",
  pdf: "./documento.pdf",
  downloadName: "documento.pdf"
};
```

Lascia `title` vuoto per usare il titolo nei metadati del PDF; per un file aperto localmente, in mancanza di titolo viene usato il nome del file. Il PDF predefinito deve trovarsi nello stesso sito per evitare restrizioni tra siti diversi. I colori sono all'inizio di `assets/style.css`.

## Comandi

- Trascina un angolo della pagina, fai clic o scorri con il dito per sfogliare.
- Usa i pulsanti con le frecce o i tasti freccia della tastiera.
- Inserisci un numero nel campo **Pagina** e premi Invio per raggiungerla.
- **Home** e **Fine/End** raggiungono l'inizio e la fine.
- **Ingrandisci** apre una vista dettagliata. Usa +/− e scorri; qui le frecce cambiano una pagina alla volta. **Esc** chiude.
- **Scarica** apre o scarica il PDF originale, secondo le impostazioni del browser.
- Il pulsante di schermo intero funziona nei browser che lo supportano; su alcuni iPhone è disponibile soltanto la normale vista del browser.

Su schermi ampi si vedono due pagine; sugli schermi stretti una. La prima pagina è la copertina. Le proporzioni del documento sono mantenute, anche per pagine orizzontali; se il PDF ha formati misti, le pagine vengono adattate senza deformarle.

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
| `documento.pdf` | Documento pubblicato: sostituiscilo con il tuo |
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
- Interfaccia e documento dimostrativo: licenza MIT, vedi `LICENSE`.

Guida ufficiale GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
